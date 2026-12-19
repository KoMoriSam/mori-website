import { nextTick, onBeforeUnmount, watch } from "vue";
import { useLayoutMotion } from "@/core/composables/layout/useLayoutMotion";

const COMPACT_DURATION = 350;
const NAVBAR_SYNC_DURATION = 200;
const TRANSITION_EASING = "cubic-bezier(0.4, 0, 0.2, 1)";

export function useMobileTocTransition(root, body, compact, navbarOffset) {
  const motion = useLayoutMotion();
  let revision = 0;
  let compactAnimating = false;
  let offsetAnimation = null;

  const cancelOffsetAnimation = () => {
    if (!offsetAnimation) return;
    const animation = offsetAnimation;
    offsetAnimation = null;
    animation.cancel();
  };

  const capture = () => {
    const element = root.value;
    if (!element?.getClientRects().length || !body.value) return null;
    return {
      root: element.getBoundingClientRect(),
      body: body.value.getBoundingClientRect(),
      parts: ["backdrop", "surface", "label", "track"].flatMap((name) => {
        const part = element.querySelector(`[data-mobile-toc-${name}]`);
        return part
          ? [
              {
                name,
                element: part,
                rect: part.getBoundingClientRect(),
                opacity: Number(getComputedStyle(part).opacity),
              },
            ]
          : [];
      }),
    };
  };

  watch(
    [compact, navbarOffset],
    async ([nextCompact], [prevCompact]) => {
      const compactChanged = nextCompact !== prevCompact;
      const current = ++revision;
      const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;

      // Only the sticky navbar offset changed and no compact morph is running:
      // glide root in lockstep with NavBar (200ms) without locking global layoutMotionActive.
      if (!compactChanged && !compactAnimating) {
        const element = root.value;
        if (
          !element?.getClientRects().length ||
          !element.animate ||
          reducedMotion
        ) {
          cancelOffsetAnimation();
          return;
        }
        const beforeTop = element.getBoundingClientRect().top;
        cancelOffsetAnimation();
        await nextTick();
        if (current !== revision || !root.value?.getClientRects().length) {
          return;
        }
        const delta = beforeTop - root.value.getBoundingClientRect().top;
        if (Math.abs(delta) < 0.5) return;

        const animation = new Animation(
          new KeyframeEffect(
            root.value,
            [
              { transform: `translateY(${delta}px)` },
              { transform: "translateY(0)" },
            ],
            {
              duration: NAVBAR_SYNC_DURATION,
              easing: TRANSITION_EASING,
              fill: "both",
            },
          ),
          document.timeline,
        );
        offsetAnimation = animation;
        animation.play();
        const settle = () => {
          if (offsetAnimation !== animation) return;
          offsetAnimation = null;
          animation.cancel();
        };
        animation.finished.then(settle, settle);
        return;
      }

      const before = capture();
      cancelOffsetAnimation();
      motion.cancel();
      compactAnimating = false;
      if (!before || !root.value.animate || reducedMotion) return;

      compactAnimating = true;
      motion.start();
      await nextTick();
      if (current !== revision) return;
      const after = capture();
      if (!after) {
        compactAnimating = false;
        motion.finish();
        return;
      }

      // Commit the final layout once; move real elements without resizing the article each frame.
      const animations = [];
      const origins = new Map();
      const animate = (element, frames) => {
        origins.set(element, element.style.transformOrigin);
        element.style.transformOrigin = "0 0";
        const animation = new Animation(
          new KeyframeEffect(element, frames, {
            duration: COMPACT_DURATION,
            easing: TRANSITION_EASING,
            fill: "both",
          }),
          document.timeline,
        );
        animations.push(animation);
      };
      const rootDelta = before.root.top - after.root.top;
      if (Math.abs(rootDelta) >= 0.5) {
        animate(root.value, [
          { transform: `translateY(${rootDelta}px)` },
          { transform: "translateY(0)" },
        ]);
      }
      const bodyDelta = before.body.top - after.body.top;
      if (Math.abs(bodyDelta) >= 0.5) {
        animate(body.value, [
          { transform: `translateY(${bodyDelta}px)` },
          { transform: "translateY(0)" },
        ]);
      }
      for (const target of after.parts) {
        const source = before.parts.find(
          (part) => part.element === target.element,
        );
        if (!source || !target.rect.width || !target.rect.height) continue;
        const x =
          source.rect.left -
          before.root.left -
          (target.rect.left - after.root.left);
        const y =
          source.rect.top -
          before.root.top -
          (target.rect.top - after.root.top);
        if (["backdrop", "surface"].includes(target.name)) {
          // These empty, contained absolute layers resize without stretching borders or relaying out the article.
          animate(target.element, [
            {
              transform: `translate(${x}px, ${y}px)`,
              width: `${source.rect.width}px`,
              height: `${source.rect.height}px`,
              opacity: source.opacity,
            },
            {
              transform: "translate(0, 0)",
              width: `${target.rect.width}px`,
              height: `${target.rect.height}px`,
              opacity: target.opacity,
            },
          ]);
          continue;
        }
        const scaleX =
          target.name === "label" ? 1 : source.rect.width / target.rect.width;
        animate(target.element, [
          {
            transform: `translate(${x}px, ${y}px) scale(${scaleX}, 1)`,
            opacity: source.opacity,
          },
          { transform: "translate(0, 0) scale(1, 1)", opacity: target.opacity },
        ]);
      }
      // Pending play operations resolve together on the next render, after all preparation.
      for (const animation of animations) animation.play();
      motion.track(
        {
          finished: Promise.all(
            animations.map((animation) => animation.finished),
          ),
          cancel: () => animations.forEach((animation) => animation.cancel()),
        },
        () => {
          compactAnimating = false;
          for (const [element, origin] of origins) {
            element.style.transformOrigin = origin;
          }
          if (root.value?.isConnected) void root.value.offsetHeight;
          animations.forEach((animation) => animation.cancel());
        },
      );
    },
    { flush: "pre" },
  );

  onBeforeUnmount(() => {
    revision++;
    cancelOffsetAnimation();
  });
}
