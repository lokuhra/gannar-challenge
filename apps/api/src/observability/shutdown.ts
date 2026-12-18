import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';

const SWEEP_MS = 200;

/**
 * Graceful shutdown (spec 005 CA-6): on SIGTERM or SIGINT the HTTP server stops accepting
 * connections, requests in flight are answered, then the pool closes and the process exits 0.
 * A timer forces exit 1 if draining takes longer than `timeoutMs` (kept below the orchestrator's
 * kill timeout so the exit code tells the truth).
 */
export function installGracefulShutdown(app: INestApplication, timeoutMs: number): void {
  let isStopping = false;
  const stop = (signal: string): void => {
    if (isStopping) return;
    isStopping = true;
    process.stderr.write(`${signal} received, draining requests in flight\n`);
    setTimeout(() => {
      process.stderr.write(`shutdown timed out after ${String(timeoutMs)} ms\n`);
      process.exit(1);
    }, timeoutMs).unref();
    // A keep-alive connection that finishes its request while draining stays open and would hold
    // `close()` until its idle timeout: sweep the idle ones until the server is closed.
    const server = app.getHttpServer() as Server;
    const sweeper = setInterval(() => {
      server.closeIdleConnections();
    }, SWEEP_MS);
    app.close().then(
      () => {
        clearInterval(sweeper);
        process.exit(0);
      },
      (error: unknown) => {
        clearInterval(sweeper);
        process.stderr.write(`shutdown failed: ${String(error)}\n`);
        process.exit(1);
      },
    );
  };
  process.once('SIGTERM', () => {
    stop('SIGTERM');
  });
  process.once('SIGINT', () => {
    stop('SIGINT');
  });
}
