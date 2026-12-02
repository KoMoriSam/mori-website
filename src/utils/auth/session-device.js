export function parseSessionDevice(rawValue) {
  const raw = typeof rawValue === "string" ? rawValue.trim() : "";
  if (!raw) return { label: "", icon: "ri-device-line", raw: "" };
  if (raw === "local") {
    return { label: "Local dev", icon: "ri-terminal-box-line", raw };
  }

  let browser = "";
  if (/\bEdg(?:A|iOS)?\//i.test(raw)) browser = "Edge";
  else if (/\b(?:OPR|Opera)\//i.test(raw)) browser = "Opera";
  else if (/\bFirefox\//i.test(raw) || /\bFxiOS\//i.test(raw)) browser = "Firefox";
  else if (/\bChrome\//i.test(raw) || /\bCriOS\//i.test(raw)) browser = "Chrome";
  else if (/\bSafari\//i.test(raw)) browser = "Safari";
  else if (/\bAntigravity\//i.test(raw)) browser = "Antigravity";
  else if (/\bcurl\//i.test(raw)) browser = "curl";

  let os = "";
  let icon = "ri-computer-line";
  if (/\biPhone\b/i.test(raw)) {
    os = "iPhone";
    icon = "ri-smartphone-line";
  } else if (/\biPad\b/i.test(raw)) {
    os = "iPad";
    icon = "ri-tablet-line";
  } else if (/\bAndroid\b/i.test(raw)) {
    os = "Android";
    icon = "ri-smartphone-line";
  } else if (/\bWindows\b/i.test(raw)) {
    os = "Windows";
  } else if (/\b(?:Mac OS X|Macintosh)\b/i.test(raw)) {
    os = "macOS";
    icon = "ri-macbook-line";
  } else if (/\bCrOS\b/i.test(raw)) {
    os = "ChromeOS";
  } else if (/\bLinux\b/i.test(raw)) {
    os = "Linux";
  }

  const label = browser && os
    ? `${browser} · ${os}`
    : browser || os || raw;

  return { label, icon, raw };
}
