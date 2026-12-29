import { onBeforeUnmount, onMounted } from "vue";
import { useEventListener } from "@vueuse/core";
import { fetchSiteUpdates, parseSiteUpdates, siteUpdatesPath } from "@/core/api/site-config";
import { useSiteConfigStore } from "@/core/stores/site-config";

export function useSiteUpdates() {
  const store = useSiteConfigStore();
  let socket;
  let retry;
  let heartbeat;
  let attempts = 0;
  let checking = false;
  let active = false;

  async function checkLatest() {
    if (checking) return;
    checking = true;
    try {
      const snapshot = await fetchSiteUpdates(store.updates?.live ? store.updates.updatedAt : null);
      if (active) store.applyUpdates(snapshot);
    } catch (error) {
      console.warn("Unable to refresh site messages", error);
    } finally {
      checking = false;
    }
  }

  function disconnect() {
    clearTimeout(retry);
    clearInterval(heartbeat);
    const current = socket;
    socket = null;
    current?.close();
  }

  function reconnect() {
    disconnect();
    if (!active || !navigator.onLine) return;
    void checkLatest();
    const delay = Math.min(30_000, 1000 * 2 ** Math.min(attempts++, 5));
    retry = setTimeout(connect, delay + Math.random() * 500);
  }

  function connect() {
    if (!active || !navigator.onLine || socket) return;
    clearTimeout(retry);
    const url = new URL(siteUpdatesPath, window.location.origin);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    let ws;
    try {
      ws = new WebSocket(url);
    } catch (error) {
      console.warn("Unable to connect to site updates", error);
      reconnect();
      return;
    }
    socket = ws;
    let lastReceived = Date.now();
    heartbeat = setInterval(() => {
      if (Date.now() - lastReceived > 50_000) reconnect();
      else if (ws.readyState === WebSocket.OPEN) ws.send("ping");
    }, 20_000);
    ws.onclose = () => {
      if (socket === ws) reconnect();
    };
    ws.onmessage = ({ data }) => {
      if (socket !== ws) return;
      lastReceived = Date.now();
      if (data === "pong") return;
      let snapshot;
      try {
        snapshot = parseSiteUpdates(JSON.parse(data));
      } catch (error) {
        console.warn("Invalid site message update", error);
        reconnect();
        return;
      }
      store.applyUpdates(snapshot);
      attempts = 0;
    };
  }

  function resume() {
    if (!active || document.hidden) return;
    if (socket?.readyState === WebSocket.OPEN) void checkLatest();
    else connect();
  }

  function start() {
    active = true;
    connect();
  }

  function stop() {
    active = false;
    disconnect();
  }

  onMounted(start);
  useEventListener("online", resume);
  useEventListener("offline", disconnect);
  useEventListener("pagehide", stop);
  useEventListener("pageshow", (event) => {
    if (event.persisted) start();
  });
  useEventListener("visibilitychange", resume);
  onBeforeUnmount(stop);
}
