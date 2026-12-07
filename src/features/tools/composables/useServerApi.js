import { computed } from "vue";
import { useSiteConfigStore } from "@/core/stores/site-config";
import { useFetch } from "@vueuse/core";

const API_BASE = "https://list.mczfw.com/api/";

export function useServerApi() {
  const siteConfig = useSiteConfigStore();
  const defaultServer = computed(() => siteConfig.config.tools.defaultMinecraftServer);
  const getServerInfo = async (serverAddress) => {
    const addr = serverAddress || defaultServer.value;
    const { data, error } = await useFetch(`${API_BASE}${encodeURIComponent(addr)}`).json();
    if (error.value) {
      throw new Error("获取服务器信息失败");
    }
    return data.value;
  };
  return {
    getServerInfo,
    defaultServer,
  };
}
