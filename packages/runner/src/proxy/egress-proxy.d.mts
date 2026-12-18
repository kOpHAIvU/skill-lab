import type { Server } from 'node:http';
export declare const DEFAULT_ALLOW: string[];
export declare function allowed(host: string, port: number, allow: string[], ports: number[]): boolean;
export declare function startProxy(o?: {
  port?: number;
  host?: string;
  allow?: string[];
  ports?: number[];
  log?: (line: string) => void;
}): Promise<Server>;
