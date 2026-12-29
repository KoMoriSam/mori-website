const pendingRequests = new Map();

export async function readBuildData(name, filename = "") {
  if (import.meta.env.SSR) {
    const { readFile } = process.getBuiltinModule("node:fs/promises");
    return JSON.parse(
      await readFile(`${process.env.SSG_DATA_DIR}/${name}.json`, "utf8"),
    );
  }
  const safeFile =
    typeof filename === "string" &&
    /^[a-z0-9_-]+(?:-[a-f0-9]{8})?\.json$/i.test(filename)
      ? filename
      : `${name}.json`;
  const url = `${import.meta.env.BASE_URL}site-data/${safeFile}`;
  if (pendingRequests.has(url)) return pendingRequests.get(url);

  const isHashed = /-[a-f0-9]{8}\.json$/i.test(safeFile);
  const request = fetch(
    url,
    isHashed
      ? { credentials: "same-origin" }
      : { cache: "no-cache", credentials: "same-origin" },
  )
    .then((response) => {
      if (!response.ok) throw new Error(`Missing site data: ${name}`);
      return response.json();
    })
    .catch((error) => {
      pendingRequests.delete(url);
      throw error;
    });
  pendingRequests.set(url, request);
  return request;
}
