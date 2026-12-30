const IPV6_GROUPS = 8;
/** One household or phone holds a whole /64, so all of it shares one limit. */
const IPV6_NETWORK_GROUPS = 4;

/** The key for rate limits. The address is only compared, never stored. */
export function clientKey(ip: string | null): string {
  if (ip === null) return "unknown";
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.toLowerCase().split("::");
  const groups = head === "" ? [] : head.split(":");
  if (tail !== undefined) {
    const rest = tail === "" ? [] : tail.split(":");
    while (groups.length + rest.length < IPV6_GROUPS) groups.push("0");
    groups.push(...rest);
  }
  return groups.slice(0, IPV6_NETWORK_GROUPS).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}
