export interface HttpRequest {
  method: 'GET' | 'POST';
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

/** One HTTP round trip. Implementations never throw for a non-2xx status. */
export type Transport = (request: HttpRequest) => Promise<HttpResponse>;
