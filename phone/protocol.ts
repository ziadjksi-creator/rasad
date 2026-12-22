export interface NetRequest { url: string; method: string; headers: Record<string, string>; body?: string }
export interface NetResponse { status: number; headers: Record<string, string>; text: string }
export interface ApiReply { status: number; type: string; text: string }

export type ToWorker =
  | { t: 'init'; onWifi: boolean }
  | { t: 'network'; onWifi: boolean }
  | { t: 'api'; id: number; method: string; path: string; body: unknown }
  | { t: 'net'; id: number; res?: NetResponse; error?: string };
export type FromWorker =
  | { t: 'ready' }
  | { t: 'failed'; error: string }
  | { t: 'api'; id: number; reply: ApiReply }
  | { t: 'net'; id: number; req: NetRequest };
