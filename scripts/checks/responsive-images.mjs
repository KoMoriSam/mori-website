import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { createSSRApp, h } from "vue";
import { renderToString } from "@vue/server-renderer";
import { generateImageVariants } from "../lib/generate-image-variants.mjs";
import {
  getImageAttrs,
  getImageUrl,
  loadImageManifest,
  registerImageManifest,
  restoreOriginalImage,
  syncImageElementState,
} from "../../src/core/media/responsive-images.js";
import {
  buildRetryImageUrl,
  canRetryImageUrl,
  createImageRetryController,
  getRememberedImageDimensions,
  isSignedImageUrl,
  rememberImageDimensions,
  stripRetryParam,
} from "../../src/core/media/image-retry.js";
import {
  parseHtmlFragment,
  renderHtmlFragment,
} from "../../src/features/markdown/utils/render-html-vnodes.js";
import { createArticleAssetResolver } from "../../src/core/utils/resolve-content-assets.js";

const tempRoot = path.resolve(".tmp");
sharp.cache(false);
await mkdir(tempRoot, { recursive: true });
const fixture = await mkdtemp(path.join(tempRoot, "responsive-images-"));
const previousCache = process.env.SSG_IMAGE_CACHE;
const cache = path.join(fixture, ".cache");
process.env.SSG_IMAGE_CACHE = cache;
try {
  const source = await sharp({
    create: { width: 1000, height: 600, channels: 4, background: "#abcdef80" },
  })
    .png()
    .toBuffer();
  await writeFile(path.join(fixture, "中文 图.png"), source);
  await sharp({
    create: { width: 40, height: 20, channels: 3, background: "#abcdef" },
  })
    .jpeg()
    .toFile(path.join(fixture, "small.jpg"));
  await sharp({
    create: { width: 80, height: 40, channels: 3, background: "#abcdef" },
  })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toFile(path.join(fixture, "rotated.jpg"));
  const animation = await readFile("public/assets/images/animates/idle.gif");
  assert.ok((await sharp(animation, { animated: true }).metadata()).pages > 1);
  await writeFile(path.join(fixture, "animation.gif"), animation);
  const frameWidth = 96;
  const frameHeight = 64;
  const pixels = Buffer.alloc(frameWidth * frameHeight * 3 * 4);
  for (let frame = 0; frame < 3; frame += 1) {
    for (let y = 8; y < frameHeight - 8; y += 1) {
      for (let x = 8; x < frameWidth - 8; x += 1) {
        const offset = ((frame * frameHeight + y) * frameWidth + x) * 4;
        pixels[offset] = (x * 7 + frame * 80) % 256;
        pixels[offset + 1] = (y * 11 + frame * 50) % 256;
        pixels[offset + 2] = (x * y + frame * 120) % 256;
        pixels[offset + 3] = 255;
      }
    }
  }
  const timedAnimation = await sharp(pixels, {
    raw: {
      width: frameWidth,
      height: frameHeight * 3,
      channels: 4,
      pageHeight: frameHeight,
    },
  })
    .gif({ loop: 3, delay: [40, 90, 150], keepDuplicateFrames: true })
    .toBuffer();
  await writeFile(path.join(fixture, "timed-animation.gif"), timedAnimation);
  await sharp(timedAnimation, { animated: true })
    .webp({ lossless: true })
    .toFile(path.join(fixture, "timed-animation.webp"));
  const animationMetadata = await sharp(animation).metadata();
  const headerLength =
    13 + (animation[10] & 0x80 ? 3 * 2 ** ((animation[10] & 7) + 1) : 0);
  const repetitions = Math.ceil(
    300_000_000 /
      (animationMetadata.width *
        animationMetadata.height *
        animationMetadata.pages),
  );
  const largeAnimation = Buffer.concat([
    animation.subarray(0, headerLength),
    ...Array.from({ length: repetitions }, () =>
      animation.subarray(headerLength, -1),
    ),
    Buffer.from([0x3b]),
  ]);
  await assert.rejects(
    sharp(largeAnimation, { animated: true }).metadata(),
    /pixel limit/u,
  );
  await writeFile(path.join(fixture, "large-animation.gif"), largeAnimation);
  await writeFile(
    path.join(fixture, "vector.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>',
  );

  const manifest = await generateImageVariants({ root: fixture });
  assert.equal(Object.keys(manifest.images).length, 7);
  const entry = manifest.images["%E4%B8%AD%E6%96%87%20%E5%9B%BE.png"];
  assert.deepEqual(
    entry.variants.map(({ width }) => width),
    [64, 128, 320, 640, 960, 1000],
  );
  assert.deepEqual(
    manifest.images["small.jpg"].variants.map(({ width }) => width),
    [40],
  );
  assert.equal(manifest.images["rotated.jpg"].width, 40);
  assert.equal(manifest.images["rotated.jpg"].height, 80);
  for (const variant of entry.variants) {
    const metadata = await sharp(path.join(fixture, variant.src)).metadata();
    assert.equal(metadata.format, "webp");
    assert.equal(metadata.width, variant.width);
    assert.equal(metadata.height, variant.height);
    assert.ok(metadata.hasAlpha);
  }
  for (const key of [
    "animation.gif",
    "timed-animation.gif",
    "timed-animation.webp",
    "large-animation.gif",
  ]) {
    const originalMetadata = await sharp(path.join(fixture, key)).metadata();
    const animatedEntry = manifest.images[key];
    assert.equal(animatedEntry.width, originalMetadata.width);
    assert.equal(animatedEntry.height, originalMetadata.height);
    assert.ok(
      animatedEntry.variants.some(({ src }) => src.startsWith("_optimized/")),
      `${key} has compressed animation variants`,
    );
    for (const variant of animatedEntry.variants) {
      const result = await sharp(path.join(fixture, variant.src)).metadata();
      assert.ok(result.pages > 1);
      assert.equal(result.loop, originalMetadata.loop);
      assert.equal(
        result.delay.reduce((sum, delay) => sum + delay, 0),
        originalMetadata.delay.reduce((sum, delay) => sum + delay, 0),
      );
      assert.equal(result.width, variant.width);
      assert.equal(result.height, variant.height);
      assert.ok(variant.width <= originalMetadata.width);
      if (variant.src.startsWith("_optimized/")) {
        assert.ok(
          variant.width * variant.height * originalMetadata.pages <=
            64 * 1024 * 1024,
        );
        assert.ok(
          (await stat(path.join(fixture, variant.src))).size <
            (await stat(path.join(fixture, key))).size,
        );
      }
      if (key.startsWith("timed-")) {
        assert.equal(result.pages, 3);
        assert.deepEqual(result.delay, [40, 90, 150]);
        assert.ok(result.hasAlpha);
        const { data, info } = await sharp(path.join(fixture, variant.src), {
          animated: true,
        })
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        const stride =
          ((info.width * info.height) / result.pages) * info.channels;
        for (let frame = 0; frame < result.pages; frame += 1)
          assert.equal(data[frame * stride + 3], 0);
        assert.notDeepEqual(
          data.subarray(0, stride),
          data.subarray(stride, stride * 2),
        );
      }
    }
  }
  assert.deepEqual(await readFile(path.join(fixture, "中文 图.png")), source);
  assert.deepEqual(
    await readFile(path.join(fixture, "animation.gif")),
    animation,
  );
  assert.deepEqual(
    await readFile(path.join(fixture, "large-animation.gif")),
    largeAnimation,
  );
  const variantFile = path.join(fixture, entry.variants[0].src);
  const before = (await stat(variantFile)).mtimeMs;
  assert.deepEqual(await generateImageVariants({ root: fixture }), manifest);
  assert.equal((await stat(variantFile)).mtimeMs, before);
  const cacheFiles = await readdir(cache);
  const record = path.join(cache, cacheFiles[0]);
  const originalRecord = await readFile(record);
  await writeFile(record, "corrupt");
  assert.deepEqual(await generateImageVariants({ root: fixture }), manifest);
  assert.deepEqual(await readFile(record), originalRecord);

  const oldSmall = manifest.images["small.jpg"];
  await sharp({
    create: { width: 50, height: 20, channels: 3, background: "#fedcba" },
  })
    .jpeg()
    .toFile(path.join(fixture, "small.jpg"));
  const changed = await generateImageVariants({ root: fixture });
  assert.notEqual(changed.images["small.jpg"].revision, oldSmall.revision);
  assert.deepEqual(changed.images[encodeURIComponent("中文 图.png")], entry);
  assert.equal((await stat(variantFile)).mtimeMs, before);
  await rm(path.join(fixture, "small.jpg"));
  assert.ok(
    !Object.hasOwn(
      (await generateImageVariants({ root: fixture })).images,
      "small.jpg",
    ),
  );
  await writeFile(
    path.join(fixture, "_optimized", "deadbeef-64.webp"),
    "obsolete",
  );
  await writeFile(path.join(fixture, "_optimized", "keep.txt"), "unrelated");
  await generateImageVariants({ root: fixture });
  const outputs = await readdir(path.join(fixture, "_optimized"));
  assert.ok(!outputs.includes("deadbeef-64.webp"));
  assert.ok(outputs.includes("keep.txt"));

  const base = "https://pages.example/repository/images/";
  registerImageManifest(manifest, base);
  const original = `${base}%E4%B8%AD%E6%96%87%20%E5%9B%BE.png`;
  const attrs = getImageAttrs(original, "320px");
  assert.equal(attrs["data-original-src"], original);
  assert.equal(attrs.sizes, "320px");
  assert.match(
    attrs.srcset,
    / 64w, .* 128w, .* 320w, .* 640w, .* 960w, .* 1000w$/u,
  );
  assert.equal(getImageAttrs(attrs.src)["data-original-src"], original);
  assert.deepEqual(getImageAttrs("https://unmanaged.example/image.png"), {
    src: "https://unmanaged.example/image.png",
  });
  assert.equal(
    getImageUrl(original, 1920),
    `${base}${entry.variants.at(-1).src}`,
  );
  const retryAttrs = getImageAttrs(original, "320px", { retryAttempt: 2 });
  assert.match(retryAttrs.src, /[?&]_retry=2$/u);
  assert.match(retryAttrs["data-original-src"], /[?&]_retry=2$/u);
  assert.match(retryAttrs.srcset, /_retry=2 64w,/u);

  // Image retry eligibility, signed-URL protection, cache-busting, and rate limits.
  assert.equal(canRetryImageUrl("/assets/demo.webp"), true);
  assert.equal(canRetryImageUrl("https://cdn.example/a.png"), true);
  assert.equal(canRetryImageUrl("blob:https://komori.cc/abc"), false);
  assert.equal(canRetryImageUrl("data:image/png;base64,AAAA"), false);
  assert.equal(canRetryImageUrl(""), false);
  assert.equal(
    isSignedImageUrl(
      "https://private-user-images.githubusercontent.com/1/a.png?jwt=abc",
    ),
    true,
  );
  assert.equal(
    isSignedImageUrl("https://s3.example/a.png?X-Amz-Signature=deadbeef"),
    true,
  );
  assert.equal(isSignedImageUrl("/assets/demo.webp?v=2"), false);
  assert.equal(
    buildRetryImageUrl("/assets/demo.webp?v=2#frag", 1),
    "/assets/demo.webp?v=2&_retry=1#frag",
  );
  assert.equal(
    stripRetryParam("/assets/demo.webp?v=2&_retry=1#frag"),
    "/assets/demo.webp?v=2#frag",
  );
  const signedPreview =
    "https://private-user-images.githubusercontent.com/1/a.png?jwt=secret";
  assert.equal(buildRetryImageUrl(signedPreview, 1), signedPreview);

  let fakeNow = 10_000;
  let fakeOnline = true;
  const retryController = createImageRetryController({
    now: () => fakeNow,
    isOnline: () => fakeOnline,
  });
  const testUrl = "https://cdn.example/photo.webp";
  assert.equal(retryController.getStatus(testUrl).allowed, true);

  // Attempt 1 + in-flight lock across duplicate canonical URLs.
  const firstAttempt = retryController.beginRetry(testUrl);
  assert.equal(firstAttempt.started, true);
  assert.equal(firstAttempt.attempt, 1);
  assert.equal(retryController.getStatus(`${testUrl}?_retry=1`).reason, "loading");
  assert.equal(retryController.beginRetry(testUrl).started, false);
  retryController.recordFailure(testUrl, { wasManualRetry: true });
  assert.equal(retryController.getStatus(testUrl).reason, "cooldown");
  assert.equal(retryController.getStatus(testUrl).remainingMs, 3_000);

  // Attempt 2 after 3s cooldown -> 10s cooldown on failure.
  fakeNow += 3_000;
  assert.equal(retryController.getStatus(testUrl).allowed, true);
  const secondAttempt = retryController.beginRetry(testUrl);
  assert.equal(secondAttempt.started, true);
  assert.equal(secondAttempt.attempt, 2);
  retryController.recordFailure(testUrl, { wasManualRetry: true });
  assert.equal(retryController.getStatus(testUrl).reason, "cooldown");
  assert.equal(retryController.getStatus(testUrl).remainingMs, 10_000);

  // Attempt 3 after 10s cooldown -> 60s exhausted lockout.
  fakeNow += 10_000;
  const thirdAttempt = retryController.beginRetry(testUrl);
  assert.equal(thirdAttempt.started, true);
  assert.equal(thirdAttempt.attempt, 3);
  retryController.recordFailure(testUrl, { wasManualRetry: true });
  assert.equal(retryController.getStatus(testUrl).reason, "exhausted");
  assert.equal(retryController.getStatus(testUrl).remainingMs, 60_000);
  assert.equal(retryController.beginRetry(testUrl).started, false);

  // Offline check blocks without consuming budget.
  fakeNow += 60_000;
  assert.equal(retryController.getStatus(testUrl).allowed, true);
  fakeOnline = false;
  assert.equal(retryController.getStatus(testUrl).reason, "offline");
  assert.equal(retryController.beginRetry(testUrl).started, false);
  fakeOnline = true;
  assert.equal(retryController.getStatus(testUrl).allowed, true);

  // Global burst limiter: min 500ms spacing and max 6 attempts / 15s.
  retryController.clear();
  for (let idx = 0; idx < 6; idx += 1) {
    const url = `https://cdn.example/gallery-${idx}.webp`;
    assert.equal(retryController.beginRetry(url).started, true);
    retryController.recordFailure(url, { wasManualRetry: true });
    if (idx < 5) {
      assert.equal(
        retryController.getStatus("https://cdn.example/gallery-next.webp").reason,
        "rate-limited",
      );
      fakeNow += 600;
    }
  }
  fakeNow += 600;
  assert.equal(
    retryController.getStatus("https://cdn.example/gallery-7.webp").reason,
    "rate-limited",
  );
  fakeNow += 15_000;
  assert.equal(
    retryController.getStatus("https://cdn.example/gallery-7.webp").allowed,
    true,
  );
  retryController.recordSuccess("https://cdn.example/gallery-0.webp");
  assert.equal(
    retryController.getStatus("https://cdn.example/gallery-0.webp").attempts,
    0,
  );

  // Persistent cooldown across page reload (F5), mid-request reload, and cross-tab sync.
  const storageMap = new Map();
  const mockStorage = {
    getItem: (key) => (storageMap.has(key) ? storageMap.get(key) : null),
    setItem: (key, value) => storageMap.set(key, String(value)),
    removeItem: (key) => storageMap.delete(key),
  };
  let persistNow = 50_000;
  const tabA = createImageRetryController({
    storageKey: "mori:image-retry-test",
    storage: mockStorage,
    now: () => persistNow,
    isOnline: () => true,
  });
  const secretUrl = "https://cdn.example/private/secret-chapter-image.webp";
  // Even if user refreshes mid-request before onError fires, floor cooldown & attempts persist.
  assert.equal(tabA.beginRetry(secretUrl).started, true);
  const storedRaw = mockStorage.getItem("mori:image-retry-test");
  assert.ok(storedRaw, "Cooldown state is written to storage immediately");
  assert.ok(
    !storedRaw.includes("secret-chapter-image"),
    "Plaintext image URL must never be persisted to storage",
  );
  // Simulate F5 refresh (brand-new controller instance reading the same storage).
  persistNow += 1_000;
  const reloadedTab = createImageRetryController({
    storageKey: "mori:image-retry-test",
    storage: mockStorage,
    now: () => persistNow,
    isOnline: () => true,
  });
  const afterReload = reloadedTab.getStatus(secretUrl);
  assert.equal(afterReload.allowed, false);
  assert.equal(afterReload.reason, "cooldown");
  assert.equal(afterReload.attempts, 1);
  assert.equal(afterReload.remainingMs, 2_000);

  // Exhaust retries in reloaded tab, then verify another open tab syncs the 60s lockout.
  const tabB = createImageRetryController({
    storageKey: "mori:image-retry-test",
    storage: mockStorage,
    now: () => persistNow,
    isOnline: () => true,
  });
  persistNow += 2_000;
  assert.equal(reloadedTab.beginRetry(secretUrl).started, true);
  reloadedTab.recordFailure(secretUrl, { wasManualRetry: true });
  persistNow += 10_000;
  assert.equal(reloadedTab.beginRetry(secretUrl).started, true);
  reloadedTab.recordFailure(secretUrl, { wasManualRetry: true });
  tabB.syncFromStorage();
  const syncedLockout = tabB.getStatus(secretUrl);
  assert.equal(syncedLockout.allowed, false);
  assert.equal(syncedLockout.reason, "exhausted");
  assert.equal(syncedLockout.remainingMs, 60_000);

  // Clearing removes the storage key cleanly.
  reloadedTab.clear();
  assert.equal(mockStorage.getItem("mori:image-retry-test"), null);

  // Dimension memory preserves aspect ratio across retry/reload cycles.
  rememberImageDimensions("/api/media/slides/observatory.webp?_retry=1", 1600, 1067);
  assert.deepEqual(
    getRememberedImageDimensions("/api/media/slides/observatory.webp"),
    { width: 1600, height: 1067 },
  );

  // Custom ImageComponent injection in renderHtmlFragment.
  const injectedRecords = [];
  const MockImageComponent = {
    props: ["src", "layout", "fallback", "style", "imgAttrs"],
    setup(props) {
      injectedRecords.push({ ...props });
      return () => h("span", { "data-mock-image": props.src });
    },
  };
  await renderToString(
    createSSRApp({
      render: () =>
        h(
          "div",
          null,
          renderHtmlFragment(
            parseHtmlFragment(
              `<figure class="markdown-figure"><img src="${original}" style="max-width:100%;height:auto;width:320px;"></figure>` +
                `<figure class="markdown-figure"><img src="${original}" style="max-width:100%;height:auto;width:65%;"></figure>` +
                `<p><img class="markdown-inline-image" src="/a.webp">` +
                `<a href="https://example.com"><img class="markdown-inline-image" src="/b.webp"></a></p>`,
            ),
            null,
            null,
            null,
            null,
            MockImageComponent,
          ),
        ),
    }),
  );
  assert.equal(injectedRecords.length, 4);
  assert.equal(injectedRecords[0].layout, "intrinsic");
  assert.equal(injectedRecords[0].fallback, "retry");
  assert.match(injectedRecords[0].style || "", /width:320px/u);
  assert.equal(injectedRecords[1].layout, "intrinsic");
  assert.equal(injectedRecords[1].style, undefined);
  assert.match(injectedRecords[1].imgAttrs?.style || "", /width:\s*65%/u);
  assert.equal(injectedRecords[2].layout, "inline");
  assert.equal(injectedRecords[2].fallback, "retry");
  assert.equal(injectedRecords[3].layout, "inline");
  assert.equal(injectedRecords[3].fallback, "static");
  const html = await renderToString(
    createSSRApp({
      render: () =>
        h(
          "div",
          null,
          renderHtmlFragment(
            parseHtmlFragment(
              `<figure><img src="${original}" alt="测试"><figcaption>说明</figcaption></figure>`,
            ),
          ),
        ),
    }),
  );
  assert.match(html, /srcset=/u);
  assert.match(html, /loading="lazy"/u);
  assert.match(html, /width="1000" height="600"/u);
  assert.match(html, /data-original-src=/u);
  const spoofed = await renderToString(
    createSSRApp({
      render: () =>
        h(
          "div",
          null,
          renderHtmlFragment(
            parseHtmlFragment(
              '<img src="/unknown.png" data-original-src="https://evil.example/image.png">',
            ),
          ),
        ),
    }),
  );
  assert.doesNotMatch(spoofed, /evil\.example/u);
  const fakeImage = {
    src: attrs.src,
    getAttribute(name) {
      return name === "src" ? this.src : attrs[name];
    },
    removed: [],
    removeAttribute(name) {
      this.removed.push(name);
    },
  };
  let stopped = 0;
  assert.equal(
    restoreOriginalImage({
      currentTarget: fakeImage,
      stopImmediatePropagation() {
        stopped += 1;
      },
    }),
    true,
  );
  assert.equal(fakeImage.src, original);
  assert.deepEqual(fakeImage.removed, ["srcset", "sizes"]);
  assert.equal(stopped, 1);
  assert.equal(restoreOriginalImage({ currentTarget: fakeImage }), false);
  assert.equal(fakeImage.removed.length, 2);

  // Composed onError must try original fallback before reporting permanent failure.
  let finalErrorCalls = 0;
  const composedAttrs = getImageAttrs(original, "320px", {
    onError: () => {
      finalErrorCalls += 1;
    },
  });
  const composedImage = {
    src: composedAttrs.src,
    getAttribute(name) {
      return name === "src" ? this.src : composedAttrs[name];
    },
    removeAttribute() {},
  };
  composedAttrs.onError({ currentTarget: composedImage });
  assert.equal(composedImage.src, original);
  assert.equal(finalErrorCalls, 0, "Fallback to original must not trigger final onError");
  composedAttrs.onError({ currentTarget: composedImage });
  assert.equal(finalErrorCalls, 1, "Failure on original source triggers final onError");

  // Unstarted srcset/lazy images report complete=true, naturalWidth=0, currentSrc=""
  // and must never be treated as broken during ref/mount state synchronization.
  let syncLoads = 0;
  let syncErrors = 0;
  syncImageElementState(
    { complete: true, naturalWidth: 0, currentSrc: "", getAttribute: () => null },
    {
      onLoad: () => {
        syncLoads += 1;
      },
      onError: () => {
        syncErrors += 1;
      },
    },
  );
  assert.equal(syncLoads, 0);
  assert.equal(syncErrors, 0, "Unstarted srcset/lazy image must not trigger onError");

  // Pre-hydration failure on an optimized variant must fall back to original first.
  const brokenVariant = {
    complete: true,
    naturalWidth: 0,
    currentSrc: attrs.src,
    src: attrs.src,
    getAttribute(name) {
      return name === "src" ? this.src : attrs[name];
    },
    removeAttribute() {},
  };
  syncImageElementState(brokenVariant, {
    onError: () => {
      syncErrors += 1;
    },
  });
  assert.equal(brokenVariant.src, original);
  assert.equal(syncErrors, 0, "Pre-hydration variant failure must fall back instead of failing");

  // Pre-hydration failure already on original must report onError.
  brokenVariant.currentSrc = original;
  syncImageElementState(brokenVariant, {
    onError: () => {
      syncErrors += 1;
    },
  });
  assert.equal(syncErrors, 1);

  // Completed cached image must report onLoad.
  syncImageElementState(
    { complete: true, naturalWidth: 640, currentSrc: original },
    {
      onLoad: () => {
        syncLoads += 1;
      },
    },
  );
  assert.equal(syncLoads, 1);

  registerImageManifest(
    {
      version: 1,
      images: {
        "unsafe.png": {
          width: 100,
          height: 100,
          variants: [
            { src: "javascript:alert(1)", width: 100 },
            { src: "../outside.webp", width: 100 },
            { src: "https://evil.example/x.webp", width: 100 },
          ],
        },
      },
    },
    "https://safe.example/images/",
  );
  assert.deepEqual(getImageAttrs("https://safe.example/images/unsafe.png"), {
    src: "https://safe.example/images/unsafe.png",
  });
  registerImageManifest({ version: 1, images: {} }, base);
  assert.deepEqual(getImageAttrs(original), { src: original });

  const { normalizeMarkdown } = createArticleAssetResolver(
    "https://pages.example/novel",
  );
  assert.equal(
    normalizeMarkdown('<img src="images/emotes/tea.webp" alt="tea">'),
    '<img src="https://pages.example/novel/images/emotes/tea.webp" alt="tea">',
  );
  const originalFetch = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = async () => {
    fetches += 1;
    return { ok: false, status: 404 };
  };
  try {
    await Promise.all([
      loadImageManifest("https://missing.example"),
      loadImageManifest("https://missing.example"),
    ]);
    assert.equal(fetches, 1);
    await loadImageManifest("https://missing.example");
    assert.equal(fetches, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
  console.log("检查通过：图片尺寸、动图播放、资源缓存与原图回退。");
} finally {
  if (previousCache === undefined) delete process.env.SSG_IMAGE_CACHE;
  else process.env.SSG_IMAGE_CACHE = previousCache;
  if (
    path.dirname(fixture) !== tempRoot ||
    !path.basename(fixture).startsWith("responsive-images-")
  )
    throw new Error("Unsafe fixture cleanup path");
  await rm(fixture, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
