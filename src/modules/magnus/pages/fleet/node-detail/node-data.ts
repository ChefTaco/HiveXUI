import { z } from 'zod';
import { hermesInstallationSchema, nodeWithRelationsSchema, serviceInfoSchema, storedAgentSelfUpgradeSchema, systemUpdatePostureSchema } from '@contracts/magnus/browser';

export type NodeDetail = z.output<typeof nodeWithRelationsSchema>;
export type HermesInstallation = z.output<typeof hermesInstallationSchema>;
export type SystemUpdates = z.output<typeof systemUpdatesSchema>;
export type ServiceInfo = z.output<typeof serviceInfoSchema>;

/** Read a column that holds JSON. Nothing a node reported may break the page. */
function parseJson(text: string | null | undefined): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Each element on its own, so one odd entry from a newer agent costs only that entry. */
function each<S extends z.ZodType>(schema: S, value: unknown): Array<z.output<S>> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

export const parseServices = (services: string | null | undefined): ServiceInfo[] => each(serviceInfoSchema, parseJson(services));

const wazuhSchema = z.object({
  installed: z.boolean(),
  serviceStatus: z.enum(['active', 'inactive', 'failed', 'not_installed', 'unknown']),
  enabled: z.enum(['enabled', 'disabled', 'static', 'unknown']),
  version: z.string().nullable(),
  managerAddresses: z.array(z.string()),
});
export type WazuhAgent = z.output<typeof wazuhSchema>;
export function parseWazuh(wazuh: string | null | undefined): WazuhAgent | null {
  const parsed = wazuhSchema.safeParse(parseJson(wazuh));
  return parsed.success ? parsed.data : null;
}

// An older agent reports less than the current shape, and the page shows what is there.
const systemUpdatesSchema = systemUpdatePostureSchema.partial({ unattendedUpgradesInstalled: true, periodicUpdateListsEnabled: true, periodicUnattendedUpgradeEnabled: true, fullUpgradePolicyEnabled: true });
export function parseSystemUpdates(value: string | null | undefined): SystemUpdates | null {
  const parsed = systemUpdatesSchema.safeParse(parseJson(value));
  return parsed.success ? parsed.data : null;
}

const selfUpgradeSchema = z.object({ agentSelfUpgrade: storedAgentSelfUpgradeSchema.pick({ enabled: true, reason: true, upgrade: true }) });
export type SelfUpgradeReport = z.output<typeof selfUpgradeSchema>['agentSelfUpgrade'];
/** The agent's own report on whether it can upgrade itself, and the last upgrade's outcome. */
export function selfUpgradeReport(metadata: string | null | undefined): SelfUpgradeReport | null {
  const parsed = selfUpgradeSchema.safeParse(parseJson(metadata));
  return parsed.success ? parsed.data.agentSelfUpgrade : null;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let value = Math.abs(bytes);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${bytes < 0 ? '-' : ''}${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
}

const COCKPIT_PORT = 9090;
const IPV4_OCTET = /^(?:0|[1-9]\d{0,2})$/;

/** The four octets of a dotted quad in plain decimal, each 0 to 255 with no leading zero. */
function ipv4Octets(text: string): number[] | null {
  const parts = text.split('.');
  if (parts.length !== 4 || !parts.every((part) => IPV4_OCTET.test(part))) return null;
  const octets = parts.map(Number);
  return octets.every((octet) => octet <= 255) ? octets : null;
}

function ipv6Groups(side: string): number[] | null {
  if (side === '') return [];
  const groups: number[] = [];
  const parts = side.split(':');
  for (const [index, part] of parts.entries()) {
    if (/^[0-9a-f]{1,4}$/.test(part)) {
      groups.push(Number.parseInt(part, 16));
      continue;
    }
    // Only the last part may be an embedded IPv4 address, which fills two groups.
    const octets = index === parts.length - 1 ? ipv4Octets(part) : null;
    if (!octets) return null;
    const value = octets.reduce((sum, octet) => sum * 256 + octet, 0);
    groups.push(Math.floor(value / 0x10000), value % 0x10000);
  }
  return groups;
}

/** The short form of a valid IPv6 address: lower case, with the longest run of zero groups as "::". */
function canonicalIpv6(text: string): string | null {
  const [first = '', second, ...more] = text.toLowerCase().split('::');
  if (more.length > 0) return null;
  const compressed = second !== undefined;
  const head = ipv6Groups(first);
  const tail = compressed ? ipv6Groups(second) : [];
  // An embedded IPv4 address ends the whole address, so nothing before "::" has one.
  if (!head || !tail || (compressed && first.includes('.'))) return null;
  const missing = 8 - head.length - tail.length;
  if (compressed ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...new Array<number>(missing).fill(0), ...tail];

  let start = 0;
  let length = 0;
  for (let index = 0; index < groups.length; index += 1) {
    if (groups[index] !== 0) continue;
    let end = index;
    while (groups[end] === 0) end += 1;
    if (end - index > length) {
      start = index;
      length = end - index;
    }
    index = end;
  }
  const hex = (part: readonly number[]) => part.map((group) => group.toString(16)).join(':');
  return length < 2 ? hex(groups) : `${hex(groups.slice(0, start))}::${hex(groups.slice(start + length))}`;
}

const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** A strict DNS name in lower case. A name whose last label reads as a number is an odd IPv4 spelling, not a name. */
function dnsName(text: string): string | null {
  if (text.length === 0 || text.length > 253) return null;
  const name = text.toLowerCase();
  const labels = name.split('.');
  if (!labels.every((label) => DNS_LABEL.test(label))) return null;
  return /^(?:\d+|0x[0-9a-f]*)$/.test(labels.at(-1) ?? '') ? null : name;
}

/** The host as a URL writes it: an IPv4 address, an IPv6 address in brackets, or a DNS name. */
function urlHost(address: string): string | null {
  // An IPv6 address may arrive in brackets, as a URL writes it. Brackets around anything else are refused.
  if (address.startsWith('[') || address.endsWith(']')) {
    const inner = address.slice(1, -1);
    const ipv6 = address.startsWith('[') && address.endsWith(']') && /^[A-Fa-f0-9.:]+$/.test(inner) && inner.includes(':') ? canonicalIpv6(inner) : null;
    return ipv6 ? `[${ipv6}]` : null;
  }
  // Only these characters can spell a host. No space, control character, "@", "/", "?", "#", "%", "_" or bracket.
  if (!/^[A-Za-z0-9.:-]+$/.test(address)) return null;
  if (address.includes(':')) {
    const ipv6 = canonicalIpv6(address);
    return ipv6 ? `[${ipv6}]` : null;
  }
  return ipv4Octets(address) ? address : dnsName(address);
}

export interface CockpitLink {
  href: string;
  /** The host the link opens, as the URL writes it. Shown beside the link. */
  host: string;
}

/**
 * The Cockpit link for a node address, which is free text from the server. Only an IP address or a
 * strict DNS name gives a link, and the link goes to exactly that host. Anything else offers none.
 */
export function cockpitLink(address: string): CockpitLink | null {
  const host = urlHost(address);
  if (!host) return null;
  const href = `https://${host}:${COCKPIT_PORT}/`;
  try {
    // The URL parser must read back the same host and nothing else, or there is no link.
    const url = new URL(href);
    return url.hostname === host && url.href === href ? { href, host } : null;
  } catch {
    return null;
  }
}

export const cockpitUrl = (address: string): string | null => cockpitLink(address)?.href ?? null;

const skillSchema = z.object({ slug: z.string(), category: z.string().nullable().optional(), source: z.string(), enabled: z.boolean() });
const pluginSchema = z.object({ slug: z.string(), pluginType: z.string().optional().default(''), version: z.string().nullable().optional(), status: z.string(), metadata: z.object({ description: z.string().optional() }).optional() });
export type HermesSkill = z.output<typeof skillSchema>;
type HermesPlugin = z.output<typeof pluginSchema>;

export const detectedSkills = (installation: HermesInstallation): HermesSkill[] => each(skillSchema, installation.rawStatus['skills']);
export const detectedPlugins = (installation: HermesInstallation): HermesPlugin[] => each(pluginSchema, installation.rawStatus['plugins']);

/** The installation on this node: by id, or for an unlinked one by its host. */
export function findInstallation(installations: readonly HermesInstallation[], node: Pick<NodeDetail, 'id' | 'hostname' | 'ipAddress'>): HermesInstallation | null {
  const found = installations.find((item) => item.nodeId === node.id) ?? installations.find((item) => item.hostname === node.hostname || item.hostname === node.ipAddress);
  return found && found.status !== 'not_installed' ? found : null;
}

function pluginEnabled(plugin: HermesPlugin): boolean {
  const status = plugin.status.toLowerCase();
  return status.includes('enabled') && !status.includes('not enabled') && !status.includes('disabled');
}
export function findPluginLabel(plugins: readonly HermesPlugin[], purpose: 'search' | 'crawl'): string {
  const match = plugins.filter(pluginEnabled).find((plugin) => {
    const haystack = `${plugin.slug} ${plugin.pluginType} ${plugin.metadata?.description ?? ''}`.toLowerCase();
    return purpose === 'search' ? /\b(search|web)\b/.test(haystack) : /\b(crawl|browser|firecrawl|browserbase|browser-use)\b/.test(haystack);
  });
  return match ? `${match.slug}${match.version ? ` ${match.version}` : ''}` : 'none enabled';
}
export function skillSummary(skills: readonly HermesSkill[]): string {
  if (skills.length === 0) return '0 synced';
  return `${skills.filter((skill) => skill.enabled).length} enabled / ${skills.length} total`;
}
const LOOPBACK_HOSTS = new Set(['', '0.0.0.0', '127.0.0.1', 'localhost', '::', '::1']);
/** Where the dashboard listens, as the operator would reach it. It is shown, never embedded or opened from here. */
export function hermesDashboardAddress(installation: Pick<HermesInstallation, 'dashboardHost' | 'dashboardPort' | 'hostname'>): string {
  const host = LOOPBACK_HOSTS.has(installation.dashboardHost.trim().toLowerCase().replace(/^\[|\]$/g, '')) ? installation.hostname : installation.dashboardHost;
  return `${host}:${installation.dashboardPort}`;
}

const stepSchema = z.object({ name: z.string(), status: z.enum(['pending', 'running', 'completed', 'failed', 'skipped']), error: z.string().optional() });
export type RoleStep = z.output<typeof stepSchema>;
export const parseRoleSteps = (steps: readonly unknown[]): RoleStep[] => each(stepSchema, steps);

export const SOFTWARE_NAMES = ['node', 'npm', 'python3', 'redis', 'docker', 'tailscale', 'magnus-agent'] as const;
