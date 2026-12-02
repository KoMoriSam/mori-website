import { computed, ref } from "vue";

const pad = (value) => String(value).padStart(2, "0");

export function useLiveClock(formatLocalizedDate) {
  const localNow = ref(null);
  let active = true;
  let inView = false;
  let timer;

  const localClock = computed(() => {
    const now = localNow.value;
    if (!now) {
      return {
        datetime: undefined,
        date: "—",
        time: "--:--:--",
        hours: 0,
        minutes: 0,
        seconds: 0,
        period: "",
      };
    }
    const year = now.getFullYear();
    const month = now.getMonth();
    const day = pad(now.getDate());
    const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const hours = now.getHours() % 12 || 12;
    const period = now.getHours() < 12 ? "AM" : "PM";
    const offset = -now.getTimezoneOffset();
    const zone = `${offset < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
    return {
      datetime: `${year}-${pad(month + 1)}-${day}T${time}${zone}`,
      date: formatLocalizedDate(now),
      time: `${pad(hours)}:${pad(now.getMinutes())}:${pad(now.getSeconds())} ${period}`,
      hours,
      period,
      minutes: now.getMinutes(),
      seconds: now.getSeconds(),
    };
  });

  function sync() {
    clearTimeout(timer);
    if (!active || document.hidden) return;
    localNow.value = new Date();
    if (inView) timer = setTimeout(sync, 1000 - (Date.now() % 1000));
  }

  function setInView(visible) {
    inView = visible;
    sync();
  }

  function start() {
    active = true;
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }

  return { localNow, localClock, start, setInView };
}
