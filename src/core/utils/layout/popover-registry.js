const openPopovers = new Set();

export function registerOpenPopover(entry) {
  openPopovers.add(entry);
  return () => {
    openPopovers.delete(entry);
  };
}

/**
 * Determine whether `node` belongs to `container`, tracing open Popover
 * `panel -> source` ownership across Teleport boundaries.
 */
export function containsOwnedPopoverTarget(container, node) {
  if (!container || !(node instanceof Node)) return false;
  if (container.contains(node)) return true;

  let current = node;
  const visited = new Set();
  while (current) {
    let owner = null;
    for (const entry of openPopovers) {
      if (entry.panel()?.contains(current)) {
        owner = entry;
        break;
      }
    }
    if (!owner || visited.has(owner)) return false;
    visited.add(owner);
    const source = owner.source();
    if (!(source instanceof Node)) return false;
    if (container.contains(source)) return true;
    current = source;
  }
  return false;
}

/**
 * Close all open Popovers that are not ancestors of `nextSource`, enforcing
 * sibling mutual exclusivity while preserving nested Popovers.
 */
export function closeSiblingPopovers(currentEntry, nextSource) {
  for (const entry of [...openPopovers]) {
    if (entry === currentEntry) continue;
    if (nextSource instanceof Node && entry.panel()?.contains(nextSource)) continue;
    entry.close({ restoreFocus: false });
  }
}

/**
 * Report whether any open Popover is owned by `container`.
 */
export function hasOpenPopoverOwnedBy(container) {
  if (!container) return false;
  for (const entry of openPopovers) {
    if (containsOwnedPopoverTarget(container, entry.source())) return true;
  }
  return false;
}

/**
 * Close every open Popover whose source lives inside `container`.
 */
export function closePopoversOwnedBy(container) {
  if (!container) return;
  for (const entry of [...openPopovers]) {
    const source = entry.source();
    if (containsOwnedPopoverTarget(container, source)) {
      entry.close({ restoreFocus: false });
    }
  }
}
