// Where the pages open on this device meet the sync engine, for editing a page on two devices at once.
// Small on purpose: pages load it, and the rest of syncing loads later.

export interface LivePage {
  readonly id: string;
  /** A message from another device about this page. */
  hear(from: string, msg: Record<string, unknown>): void;
  /** The other devices that have this page open and are connected now. */
  others(devices: string[]): void;
  /** Who this page is edited with live now, and which device puts the changes in order. Null when no one. */
  shared(): { with: string[]; lead: string } | null;
}

type Versions = Record<string, number>;
interface Net {
  send(to: string, msg: object): void; changed(): void; ended(id: string): void;
  /** A page's versions as saved here, and the latest version of it that this device and one with `other` both had. */
  versions(id: string): Promise<Versions>; shared(id: string, other: Versions): Promise<{ doc: never; jots: never } | null>;
}
const open = new Map<string, LivePage>();
let net: Net | null = null;

export const live = {
  /** A page opened here. Returns how to say it closed. */
  add(p: LivePage) {
    open.set(p.id, p); net?.changed();
    return () => { if (open.get(p.id) === p) { open.delete(p.id); net?.changed(); } };
  },
  pages: () => [...open.keys()],
  page: (id: string) => open.get(id),
  send: (to: string, msg: object) => net?.send(to, msg),
  /** Live editing of a page stopped: what is saved here should go across now. */
  ended: (id: string) => net?.ended(id),
  versions: (id: string) => net?.versions(id) ?? Promise.resolve({} as Versions),
  sharedVersion: (id: string, other: Versions) => net?.shared(id, other) ?? Promise.resolve(null),
  /** Set by the sync engine. */
  connect(n: Net | null) { net = n; n?.changed(); },
  get connected() { return !!net; },
};
/** Who a page is edited live with now, if anyone. */
export const liveNow = (id: string) => open.get(id)?.shared() ?? null;
