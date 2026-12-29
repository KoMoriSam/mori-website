import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  createRemixIconRule,
  extractRemixIconsFromSource,
  loadRemixIconCatalog,
} from "./remixicon-svg.mjs";

const SHARED_VIRTUAL = "virtual:remixicon-shared.css";
const RESOLVED_SHARED = "\0virtual:remixicon-shared.css";
const DOMAIN_PREFIX = "virtual:remixicon-domain/";
const RESOLVED_DOMAIN_PREFIX = "\0virtual:remixicon-domain/";
const DEV_PREFIX = "virtual:remixicon-dev/";
const RESOLVED_DEV_PREFIX = "\0virtual:remixicon-dev/";

const SOURCE_MODULE_RE = /(?:^|\/)(?:src|shared)\/.+\.(?:vue|js|mjs)$/u;

function walkSourceFiles(directory, out = []) {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, out);
    } else if (
      /\.(?:vue|js|mjs)$/.test(entry.name) &&
      !entry.name.endsWith(".generated.js")
    ) {
      out.push(full);
    }
  }
  return out;
}

function getDomainForPath(normalizedPath) {
  const srcIndex = normalizedPath.lastIndexOf("/src/");
  const rel =
    srcIndex >= 0
      ? normalizedPath.slice(srcIndex + 1)
      : normalizedPath.replace(/^\/+/, "");
  if (rel.startsWith("src/auth-center/")) return "auth-center";
  const featureMatch = rel.match(/^src\/features\/([^/]+)\//);
  if (featureMatch) return featureMatch[1];
  return "shell";
}

function buildBuckets(rootDir, catalog, scope) {
  if (scope === "auth") {
    const shared = new Set();
    const authRoots = [
      path.join(rootDir, "src/auth-center"),
      path.join(rootDir, "src/features/auth"),
      path.join(rootDir, "src/ui"),
      path.join(rootDir, "src/core"),
      path.join(rootDir, "shared"),
    ];
    for (const dir of authRoots) {
      for (const file of walkSourceFiles(dir)) {
        const icons = extractRemixIconsFromSource(
          readFileSync(file, "utf8"),
          catalog,
        );
        for (const icon of icons) shared.add(icon);
      }
    }
    return { shared, domainIcons: new Map() };
  }

  const iconDomains = new Map();
  const files = [
    ...walkSourceFiles(path.join(rootDir, "src")),
    ...walkSourceFiles(path.join(rootDir, "shared")),
  ];
  for (const file of files) {
    const normalized = file.replace(/\\/g, "/");
    const domain = getDomainForPath(normalized);
    if (domain === "auth-center") continue;
    const icons = extractRemixIconsFromSource(
      readFileSync(file, "utf8"),
      catalog,
    );
    for (const icon of icons) {
      let domains = iconDomains.get(icon);
      if (!domains) {
        domains = new Set();
        iconDomains.set(icon, domains);
      }
      domains.add(domain);
    }
  }

  const shared = new Set();
  const domainIcons = new Map();
  for (const [icon, domains] of iconDomains) {
    if (domains.has("shell") || domains.has("site") || domains.size >= 2) {
      shared.add(icon);
    } else {
      const [onlyDomain] = [...domains];
      let bucket = domainIcons.get(onlyDomain);
      if (!bucket) {
        bucket = new Set();
        domainIcons.set(onlyDomain, bucket);
      }
      bucket.add(icon);
    }
  }
  return { shared, domainIcons };
}

function renderRules(icons, catalog) {
  return [...icons]
    .sort()
    .map((name) => createRemixIconRule(name, catalog))
    .join("\n");
}

export function remixiconSvgPlugin({ scope = "site" } = {}) {
  const catalog = loadRemixIconCatalog();
  let isServe = false;
  let rootDir = process.cwd();
  let buckets = null;
  const devFileIcons = new Map();

  const ensureBuckets = () => {
    if (!buckets) buckets = buildBuckets(rootDir, catalog, scope);
    return buckets;
  };

  return {
    name: "remixicon-svg",
    configResolved(config) {
      isServe = config.command === "serve";
      rootDir = config.root || process.cwd();
      buckets = null;
    },
    resolveId(source) {
      if (source === SHARED_VIRTUAL) return RESOLVED_SHARED;
      if (source.startsWith(DOMAIN_PREFIX) && source.endsWith(".css")) {
        return `${RESOLVED_DOMAIN_PREFIX}${source.slice(DOMAIN_PREFIX.length)}`;
      }
      if (source.startsWith(DEV_PREFIX) && source.endsWith(".css")) {
        return `${RESOLVED_DEV_PREFIX}${source.slice(DEV_PREFIX.length)}`;
      }
      return null;
    },
    load(id) {
      if (id === RESOLVED_SHARED) {
        return renderRules(ensureBuckets().shared, catalog);
      }
      if (id.startsWith(RESOLVED_DOMAIN_PREFIX) && id.endsWith(".css")) {
        const domain = id.slice(RESOLVED_DOMAIN_PREFIX.length, -4);
        const icons = ensureBuckets().domainIcons.get(domain);
        return icons?.size ? renderRules(icons, catalog) : "";
      }
      if (id.startsWith(RESOLVED_DEV_PREFIX) && id.endsWith(".css")) {
        const key = id.slice(RESOLVED_DEV_PREFIX.length, -4);
        const icons = devFileIcons.get(key);
        return icons?.size ? renderRules(icons, catalog) : "";
      }
      return null;
    },
    transform(code, id, options) {
      if (options?.ssr) return null;
      if (!code || id.startsWith("\0")) return null;

      const normalized = id.replace(/\\/g, "/");
      const [filePath, query = ""] = normalized.split("?", 2);
      if (filePath.includes("/node_modules/")) return null;
      if (!SOURCE_MODULE_RE.test(filePath)) return null;
      if (query && /(?:^|&)type=style(?:&|$)/.test(query)) return null;

      const isEntryMain =
        !query &&
        (filePath.endsWith("/src/main.js") ||
          filePath.endsWith("/src/auth-center/main.js"));

      if (isServe) {
        if (!code.includes("ri-")) return null;
        const icons = extractRemixIconsFromSource(code, catalog);
        if (!icons.size) return null;
        const hash = createHash("sha1")
          .update([...icons].sort().join(","))
          .digest("hex")
          .slice(0, 12);
        devFileIcons.set(hash, icons);
        return {
          code: `${code}\nimport "${DEV_PREFIX}${hash}.css";\n`,
          map: null,
        };
      }

      const { shared, domainIcons } = ensureBuckets();
      const imports = new Set();
      if (isEntryMain) {
        imports.add(SHARED_VIRTUAL);
      }

      if (code.includes("ri-")) {
        const icons = extractRemixIconsFromSource(code, catalog);
        const domain = getDomainForPath(filePath);
        const domainBucket = domainIcons.get(domain);
        let needsShared = false;
        let needsDomain = false;
        const uncategorized = [];

        for (const icon of icons) {
          if (shared.has(icon)) {
            needsShared = true;
          } else if (domainBucket?.has(icon)) {
            needsDomain = true;
          } else {
            uncategorized.push(icon);
          }
        }
        if (needsShared) imports.add(SHARED_VIRTUAL);
        if (needsDomain) imports.add(`${DOMAIN_PREFIX}${domain}.css`);
        if (uncategorized.length) {
          const key = createHash("sha1")
            .update(uncategorized.sort().join(","))
            .digest("hex")
            .slice(0, 12);
          devFileIcons.set(key, new Set(uncategorized));
          imports.add(`${DEV_PREFIX}${key}.css`);
        }
      }

      if (!imports.size) return null;
      const lines = [...imports].map((spec) => `import "${spec}";`).join("\n");
      return {
        code: `${code}\n${lines}\n`,
        map: null,
      };
    },
  };
}
