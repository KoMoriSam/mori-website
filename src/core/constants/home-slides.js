import {
  DEFAULT_HOME_SLIDES_META,
  MEDIA_PUBLIC_PREFIX,
  MEDIA_SLIDES_PREFIX,
  SLIDE_SCALE_MIN,
} from "../../../shared/media.js";

export const HOME_SLIDES = DEFAULT_HOME_SLIDES_META.map(({ id, shotDate }) => ({
  id,
  enabled: true,
  src: `${MEDIA_PUBLIC_PREFIX}${MEDIA_SLIDES_PREFIX}${id}.webp`,
  location: {},
  description: {},
  shotDate,
  focusX: 43,
  focusY: 50,
  scale: SLIDE_SCALE_MIN,
}));

export const BUILTIN_SLIDE_CAPTIONS = Object.freeze(
  Object.fromEntries(
    DEFAULT_HOME_SLIDES_META.map(({ id, captionKey }) => [id, captionKey]),
  ),
);

export const BUILTIN_SLIDE_PHOTO_KEYS = Object.freeze(
  Object.fromEntries(
    DEFAULT_HOME_SLIDES_META.map(({ id, captionKey }) => [
      id,
      captionKey.split(".").at(-1),
    ]),
  ),
);

export const HOME_SLIDES_DEFAULTS = {
  intervalMs: 6000,
  order: "shuffle",
  items: HOME_SLIDES,
};
