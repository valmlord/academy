// design/system/proto.css `.page` and `.frame > .page`: the frame page's main, centred below 64rem, beside the
// sidebar with a wider gutter from it. A plain module, so server pages get the strings themselves.
export const FRAME_MAIN_CLASS_NAME =
  "mx-auto w-full max-w-6xl px-4 py-6 lg:mx-0 lg:px-8 lg:pt-10 lg:pb-16";

// proto.css `.column` (at most --column-max, 48rem) with the gap each page sets: the dashboard
// space-10 until it takes its new body (#793), the other pages space-8.
export const FRAME_WIDE_GAP_COLUMN_CLASS_NAME = "flex max-w-3xl flex-col gap-10";
export const FRAME_COLUMN_CLASS_NAME = "flex max-w-3xl flex-col gap-8";
