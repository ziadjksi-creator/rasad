export interface NetRequest { url: string; method: string; headers: Record<string, string>; body?: string }
/** `data`: an answer Android has already read, passed on as it is; making text of it would hold up the screen. */
export interface NetResponse { status: number; headers: Record<string, string>; text?: string; data?: unknown }
export interface ApiReply { status: number; body?: unknown; blob?: Blob }

export type ToWorker =
  | { t: 'init'; wifi: boolean; /** started by the phone's own clock, with no screen */ job?: boolean }
  | { t: 'network'; wifi: boolean }
  | { t: 'awake' }
  /** a finger is on the screen */
  | { t: 'touch' }
  | { t: 'api'; id: number; method: string; path: string; body: unknown }
  | { t: 'net'; id: number; res?: NetResponse; error?: string };
export type FromWorker =
  | { t: 'ready' }
  | { t: 'failed'; error: string }
  | { t: 'api'; id: number; reply: ApiReply }
  | { t: 'net'; id: number; req: NetRequest }
  /** the scheduled update ended */
  | { t: 'job'; report: { prices: number; down: number; up: number; reached: string[] } | null };
