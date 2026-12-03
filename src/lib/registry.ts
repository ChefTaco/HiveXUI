import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import {
  registryCapabilitiesSchema,
  registryConnectionSchema,
  registryInstallationSchema,
  registryProductListSchema,
  registryProductSchema,
  registrySetupItemSchema,
  registrySetupSchema,
  type RegistryConnection,
  type RegistryProduct,
  type RegistrySetup,
  type RegistrySetupItem,
} from '@contracts/hive-registry/browser';
import { onAccessCleared, type Product } from './transport';
import { createRequestId, failureMeta, HiveApiError, readApiFailure, REQUEST_ID_HEADER, type HiveApiErrorMeta } from './api-error';

/**
 * The Hive Registry: what this installation actually runs. runtime.json stays the bootstrap, with
 * API prefixes and OAuth clients; the Registry says which of those products are installed.
 *
 * The reads that decide which sections show are anonymous on purpose, so they use fetch and never
 * apiFetch: they must work before sign-in, and the Registry answers 401 to a credential it does
 * not recognise rather than treating it as public. The setup checklist is different. It says what
 * is still unfinished on the installation, so it is read with the signed-in person's Registry
 * client once someone is signed in (`readSetupSignedIn`), and nothing before sign-in needs it.
 */
export const REGISTRY_PREFIX = '/api/registry';
/** The Oathweave browser client of the Registry's signed-in reads; fresh setup and console-clients create it. */
export const REGISTRY_INVENTORY_CLIENT = 'hivexui-registry';
const READ_TIMEOUT_MS = 5000;
/** How long the first paint may wait. A later answer still applies, through `subscribeRegistry`. */
export const FIRST_PAINT_BUDGET_MS = 300;

export type RegistryState =
  /** Not asked yet, or never asked: legacy recovery and the authorization portal have no Registry. */
  | { status: 'pending' }
  | {
      status: 'ready';
      installationId: string;
      installed: ReadonlySet<string>;
      /**
       * The first-run setup checklist, or null: before sign-in on a Registry that keeps it for
       * signed-in readers, or when the Registry recorded none (or is older).
       */
      setup: RegistrySetup | null;
    }
  /** `empty`: it answered, but listed nothing this console is configured for. */
  | { status: 'unavailable'; reason: 'unreachable' | 'malformed' | 'empty' };

/** Why a Registry read failed decides what the overview says, so the reason is kept. */
class RegistryError extends HiveApiError {
  override name = 'RegistryError';
  constructor(
    readonly reason: 'unreachable' | 'malformed',
    status = reason === 'unreachable' ? 503 : 502,
    meta: HiveApiErrorMeta & { code?: string | undefined } = {},
  ) {
    super(status, 'The Hive Registry could not be read', meta);
  }
}

async function read<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(REGISTRY_PREFIX + path, {
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      headers: { Accept: 'application/json', [REQUEST_ID_HEADER]: createRequestId() },
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
  } catch {
    throw new RegistryError('unreachable');
  }
  if (!response.ok) {
    const failure = await readApiFailure(response);
    throw new RegistryError('unreachable', failure.status, { ...failureMeta(failure), code: failure.code });
  }
  const body: unknown = await response.json().catch(() => {
    throw new RegistryError('malformed');
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new RegistryError('malformed');
  return parsed.data;
}

/**
 * The setup checklist, read one item at a time. A checklist this console cannot read must never
 * cost the installation read, so a malformed one is dropped, and so is an item a newer controller
 * wrote in a shape this contract does not know; the rest still show.
 */
const lenientSetup = registrySetupSchema
  .extend({
    items: z
      .array(z.unknown())
      .max(32)
      .transform((items) => items.flatMap((item) => {
        const parsed = registrySetupItemSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      })),
  })
  .optional()
  .catch(undefined);
const installationSchema = registryInstallationSchema.extend({ setup: lenientSetup });

/** Reads what is installed. Never rejects: every failure is a state the console can fall back from. */
export async function readRegistryState(configured: readonly Product[]): Promise<RegistryState> {
  try {
    const installation = await read('/v1/installation', installationSchema);
    const installed = new Set(installation.products);
    // An installation always has Oathweave, so answering with none of the configured products
    // means the record is not complete: before its first sync, or while activating. Hiding every
    // section would blank the console, so this falls back like any other unusable answer.
    if (configured.length > 0 && !configured.some((product) => installed.has(product)))
      return { status: 'unavailable', reason: 'empty' };
    return { status: 'ready', installationId: installation.id, installed, setup: installation.setup ?? null };
  } catch (error) {
    return { status: 'unavailable', reason: error instanceof RegistryError ? error.reason : 'malformed' };
  }
}

const same = (a: RegistryState, b: RegistryState): boolean => {
  if (a.status === 'ready' && b.status === 'ready')
    return (
      a.installationId === b.installationId &&
      a.installed.size === b.installed.size &&
      [...a.installed].every((id) => b.installed.has(id)) &&
      JSON.stringify(a.setup) === JSON.stringify(b.setup)
    );
  if (a.status === 'unavailable' && b.status === 'unavailable') return a.reason === b.reason;
  return a.status === b.status;
};

let state: RegistryState = { status: 'pending' };
let configuredProducts: readonly Product[] = [];
let inFlight: Promise<void> | undefined;
const listeners = new Set<() => void>();

export const registryState = (): RegistryState => state;
export function subscribeRegistry(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export const useRegistry = (): RegistryState => useSyncExternalStore(subscribeRegistry, registryState, registryState);

/** The Registry's half of the intersection. Without a usable answer, it has no objection. */
export const registryAllows = (product: Product): boolean => state.status !== 'ready' || state.installed.has(product);

function apply(next: RegistryState): void {
  if (same(state, next)) return;
  state = next;
  for (const listener of [...listeners]) listener();
}

/**
 * A signed-in read of a Registry path (`/v1/...`), or null when this installation has no Registry
 * sign-in. The runtime supplies it: this file cannot import the runtime, which imports this file.
 */
export type SignedInRegistryRead = (path: string) => Promise<Response | null>;
let signedInRead: SignedInRegistryRead | undefined;
/** The checklist the signed-in read last returned. Forgotten at sign-out. */
let signedInSetup: RegistrySetup | null = null;
/** The Registry refused this sign-in the checklist (or is older and takes no sign-in here): not asked again. */
let signedInRefused = false;
/** Moves at every sign-out, so an answer that arrives afterwards is dropped. */
let signedInEpoch = 0;

/**
 * The checklist for a `ready` answer that carries none. A Registry that still gives the checklist
 * to anyone needs no second read, and would refuse this token; one that keeps it for signed-in
 * readers answers here. Never rejects: a failed read keeps the last answer and costs nothing else.
 */
async function withSignedInSetup(next: RegistryState): Promise<RegistryState> {
  if (next.status !== 'ready' || next.setup) return next;
  const read = signedInRead;
  const epoch = signedInEpoch;
  if (read && !signedInRefused) {
    try {
      const response = await read('/v1/installation');
      if (epoch !== signedInEpoch) return next;
      if (response?.ok) {
        const parsed = installationSchema.safeParse(await response.json().catch(() => null));
        if (epoch !== signedInEpoch) return next;
        if (parsed.success && parsed.data.id === next.installationId) signedInSetup = parsed.data.setup ?? null;
      } else if (response && [401, 403, 404].includes(response.status)) {
        signedInRefused = true;
        signedInSetup = null;
      }
    } catch {
      // Unreachable, or the Registry sign-in failed: the last answer stays.
    }
  }
  if (epoch !== signedInEpoch) return next;
  return signedInSetup ? { ...next, setup: signedInSetup } : next;
}

/**
 * Starts reading the setup checklist as the signed-in person. Call it only once someone is signed
 * in: the read asks Oathweave for a Registry token. Asking again while it is on does nothing.
 */
export function readSetupSignedIn(read: SignedInRegistryRead): Promise<void> {
  if (signedInRead) return Promise.resolve();
  stopAtSignOut ??= onAccessCleared(forgetSignedInSetup);
  signedInRead = read;
  // A refresh already on its way started without the sign-in: ask again after it.
  const before = inFlight;
  return before ? before.then(() => refreshRegistry()) : refreshRegistry();
}

// Sign-out and the end of a session clear every token. The checklist read with one goes with them,
// so the sign-in screen and the next person start without it.
let stopAtSignOut: (() => void) | undefined;
function forgetSignedInSetup(): void {
  signedInEpoch++;
  signedInRead = undefined;
  signedInRefused = false;
  if (!signedInSetup) return;
  const dropped = signedInSetup;
  signedInSetup = null;
  if (state.status === 'ready' && state.setup === dropped) apply({ ...state, setup: null });
}

/** Asks again. A repeated answer changes nothing, so polling does not re-render the shell. */
export function refreshRegistry(): Promise<void> {
  inFlight ??= readRegistryState(configuredProducts)
    .then(withSignedInSetup)
    .then((next) => {
      inFlight = undefined;
      apply(next);
    });
  return inFlight;
}

/** Waits briefly, so a normal load paints the right sections with no flash, but never for long. */
export async function startRegistry(configured: readonly Product[]): Promise<void> {
  configuredProducts = configured;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    refreshRegistry(),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, FIRST_PAINT_BUDGET_MS);
    }),
  ]);
  clearTimeout(timer);
}

/** What the overview says when the Registry cannot be used. */
export function registryWarning(current: RegistryState): string | null {
  if (current.status !== 'unavailable') return null;
  const fallback = 'Sections follow runtime.json until it answers, so one may show a product that is not really installed.';
  if (current.reason === 'empty')
    return `The Hive Registry lists no product this console is configured for, so the installation may still be activating. ${fallback}`;
  if (current.reason === 'malformed')
    return `The Hive Registry sent an answer this console cannot read. Every installation runs one, so something is wrong. ${fallback}`;
  return `The Hive Registry is not answering. Every installation runs one, so something is wrong. ${fallback}`;
}

export type { RegistryConnection, RegistryProduct, RegistrySetup, RegistrySetupItem };

/** The setup checklist the Registry recorded, or null without a usable answer or checklist. */
export const registrySetup = (current: RegistryState): RegistrySetup | null => (current.status === 'ready' ? current.setup : null);
/** The checklist items still waiting for a person. */
export const pendingSetupItems = (current: RegistryState): RegistrySetupItem[] => registrySetup(current)?.items.filter((item) => item.status === 'pending') ?? [];

/**
 * The contract's capabilities, read one capability at a time. The contract holds `events.v1` to a
 * same-origin path, so a product announcing an unusable path would fail the whole catalog read.
 * Here that capability is dropped instead: the product stays listed and simply serves no feed.
 * A capability added to the contract later is read strictly until it is listed here too.
 */
const lenientCapabilities = registryCapabilitiesSchema
  .extend({
    'events.v1': registryCapabilitiesSchema.shape['events.v1'].catch(undefined),
    'inventory.v1': registryCapabilitiesSchema.shape['inventory.v1'].catch(undefined),
    'audit.v1': registryCapabilitiesSchema.shape['audit.v1'].catch(undefined),
  })
  .optional()
  .catch(undefined);
export const catalogProductSchema = registryProductSchema.extend({ capabilities: lenientCapabilities });
const catalogProductListSchema = registryProductListSchema.extend({ products: z.array(catalogProductSchema).max(512) });
export const catalogConnectionSchema = registryConnectionSchema.extend({ capabilities: lenientCapabilities });

export interface RegistryEntry {
  product: RegistryProduct;
  /** Null when this product's own connection could not be read. */
  connection: RegistryConnection | null;
}

/**
 * Installed products with their connections. `presented` drops a product before its connection is
 * asked for. A failed connection costs that product its native URLs, not the whole list.
 */
export async function readRegistryCatalog(presented: (id: string) => boolean): Promise<RegistryEntry[]> {
  const { products } = await read('/v1/products?installed=true', catalogProductListSchema);
  return Promise.all(
    products
      .filter((product) => product.installed && presented(product.id))
      .map(async (product) => ({
        product,
        connection: await read(`/v1/products/${encodeURIComponent(product.id)}/connection`, catalogConnectionSchema).catch(() => null),
      })),
  );
}

/** The one inventory path HiveXUI reads, and the one the ingress forwards. */
export const REGISTRY_INVENTORY_PATH = '/v1/inventory';
let inventoryAnnounced: Promise<boolean> | undefined;
/**
 * Whether this Registry serves the signed-in inventory read (`inventory.v1`, Registry 1.4.0). Its
 * own public product entry announces it; runtime.json does not, because an older UI refuses an
 * unknown product key after a rollback. Asked once per page load; a failed read is asked again.
 */
export function registryAnnouncesInventory(): Promise<boolean> {
  inventoryAnnounced ??= read('/v1/products/hive-registry', catalogProductSchema).then(
    (product) => product.capabilities?.['inventory.v1']?.path === REGISTRY_INVENTORY_PATH,
    () => {
      inventoryAnnounced = undefined;
      return false;
    },
  );
  return inventoryAnnounced;
}
