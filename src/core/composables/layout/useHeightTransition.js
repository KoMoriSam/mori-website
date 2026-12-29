import { nextTick, onBeforeUnmount, toValue, watch } from "vue";
import { useLayoutMotion } from "./useLayoutMotion";

export function useHeightTransition(surface, source, { enabled = true, duration = 300, onSettled, pauseEffects } = {}) {
  const motion = useLayoutMotion({ pauseEffects });
  let revision = 0;
  let restoreOverflow = () => {};

  function cancel() {
    revision++;
    motion.cancel();
    restoreOverflow();
    restoreOverflow = () => {};
  }

  watch(source, async () => {
    const element = surface.value;
    const height = element?.getBoundingClientRect().height;
    cancel();
    const current = revision;
    if (!toValue(enabled) || !element?.animate
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      onSettled?.();
      return;
    }

    await nextTick();
    if (current !== revision || !element.isConnected) return;
    const targetHeight = element.getBoundingClientRect().height;
    if (height === targetHeight) {
      onSettled?.();
      return;
    }
    const overflow = element.style.overflow;
    element.style.overflow = "hidden";
    restoreOverflow = () => { element.style.overflow = overflow; };
    const animation = element.animate([
      { height: `${height}px` },
      { height: `${targetHeight}px` },
    ], { duration, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    motion.track(animation, () => {
      if (current !== revision) return;
      restoreOverflow();
      restoreOverflow = () => {};
      onSettled?.();
    });
  }, { flush: "pre" });

  watch(() => toValue(enabled), cancel);
  onBeforeUnmount(cancel);
}
