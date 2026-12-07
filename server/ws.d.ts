declare module 'ws' {
  import type { EventEmitter } from 'node:events';

  class WebSocket extends EventEmitter {
    static readonly CONNECTING: number;
    static readonly OPEN: number;
    static readonly CLOSING: number;
    static readonly CLOSED: number;
    readonly readyState: number;
    constructor(address: string, options?: Record<string, unknown>);
    send(data: string | Buffer | ArrayBuffer): void;
    close(code?: number, reason?: string): void;
    terminate(): void;
  }

  export = WebSocket;
}
