// @vitest-environment node
// T62: the diagrams, the README and the production compose file must tell the same story.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (path: string): string =>
  readFileSync(join(ROOT, path), 'utf8').replaceAll('\r\n', '\n');

const compose = read('infra/prod/docker-compose.yml');
const system = read('docs/diagrams/01-system.md');
const aws = read('docs/diagrams/02-aws-production.md');
const awsMermaid = read('docs/diagrams/02-aws-production.mmd');
const readme = read('README.md');

const services = [
  ...compose
    .slice(compose.indexOf('\nservices:\n'), compose.indexOf('\nnetworks:\n'))
    .matchAll(/^ {2}([a-z][a-z0-9-]*):/gm),
].map((match) => match[1] ?? '');

const replicas = (name: string): number =>
  services.filter((service) => new RegExp(`^${name}-\\d+$`).test(service)).length;

/** Name each non-replicated compose service has in diagram 1. */
const DRAWN_AS: Readonly<Record<string, string>> = {
  postgres: 'PostgreSQL 17',
  proxy: 'Caddy',
  migrate: 'migrate<br/>',
  backup: 'backup<br/>',
};

/** Actions of one player BFF route, read from its route file. */
function actions(route: string): string[] {
  const source = read(`apps/web/app/api/${route}/route.ts`);
  const maps = [...source.matchAll(/const (?:READS|WRITES|ACTIONS)\b[^=]*= \{([^}]*)\}/g)];
  return maps.flatMap((map) =>
    [...(map[1] ?? '').matchAll(/(?:^|,)\s*'?([a-z-]+)'?(?=\s*(?::|,|$))/g)].map(
      (entry) => entry[1] ?? '',
    ),
  );
}

const PLAYER_ROUTES = [
  ['player', '[action]'],
  ['demo', '[...path]'],
  ['wallet', '[action]'],
] as const;

describe('diagrams, README and compose agree (T62)', () => {
  it('diagram 1 draws every compose service and the right replica counts', () => {
    expect(replicas('api')).toBeGreaterThan(0);
    expect(system).toContain(`api x${String(replicas('api'))} (`);
    expect(system).toContain(`web x${String(replicas('web'))} (`);
    for (const service of services) {
      const drawn = DRAWN_AS[service] ?? service;
      expect(system, `compose service ${service}`).toContain(drawn);
    }
  });

  it('the README states the same API replica count', () => {
    expect(readme).toContain(`${String(replicas('api'))} API replicas`);
  });

  it('diagram 1 names every player BFF route and no removed one', () => {
    for (const [group, segment] of PLAYER_ROUTES) {
      const names = actions(`${group}/${segment}`);
      expect(names.length, group).toBeGreaterThan(0);
      for (const name of names) {
        expect(system, `/api/${group}/${name}`).toContain(`/api/${group}/${name}`);
      }
    }
    expect(system).not.toContain('/api/demo/session');
    expect(system).not.toContain('/api/demo/signout');
  });

  it('both diagrams list every secret the compose file requires', () => {
    const secrets = [...new Set([...compose.matchAll(/\$\{([A-Z_]+):\?/g)].map((m) => m[1] ?? ''))];
    expect(secrets.length).toBeGreaterThan(4);
    for (const secret of secrets) {
      expect(system, `diagram 1: ${secret}`).toContain(secret);
      // The AWS design has no container Postgres: RDS owns the master password.
      if (secret !== 'POSTGRES_PASSWORD') expect(aws, `diagram 2: ${secret}`).toContain(secret);
    }
  });

  it('diagram 1 shows the behaviour added since it was drawn', () => {
    for (const fact of [
      'closed_events',
      'EVENT_CLOSED',
      'risk_outbox',
      'gannar_backoffice',
      'player_revoked_tokens',
      'shard-event-liability.sql',
      '/v1/backoffice/operations',
    ]) {
      expect(system).toContain(fact);
    }
  });

  it('diagram 1 has one rendered SVG per mermaid block', () => {
    const blocks = system.split('```mermaid').length - 1;
    const svgs = readdirSync(join(ROOT, 'docs/diagrams')).filter((file) =>
      /^01-system-\d+\.svg$/.test(file),
    );
    expect(svgs).toHaveLength(blocks);
  });

  it('diagram 2 keeps the .md copy and the .mmd source identical, and the SVG is current', () => {
    expect(aws).toContain(`\`\`\`mermaid\n${awsMermaid.trimEnd()}\n\`\`\``);
    const svg = read('docs/diagrams/02-aws-production.svg');
    expect(svg).toContain('risk outbox');
    expect(svg).toContain('player JWT');
  });
});

/** us-east-1 and sa-east-1 monthly sums of the cost table rows whose item starts with a prefix. */
function monthly(...prefixes: string[]): [string, string] {
  const rows = read('docs/aws-cost.md')
    .split('\n')
    .filter((row) => prefixes.some((prefix) => row.startsWith(`| ${prefix}`)));
  const sum = (column: number): string => {
    const cents = rows
      .map((row) => Number((row.split('|')[column] ?? '').replaceAll(/[^0-9.]/g, '')) * 100)
      .reduce((total, value) => total + Math.round(value), 0);
    return `$${String(Math.round(cents / 100))}`;
  };
  return [sum(4), sum(6)];
}

describe('diagram 2 costs (T62)', () => {
  it('carries the cost of the API replicas and of logs and metrics from the cost table', () => {
    expect(awsMermaid).toContain(`NestJS, ${String(replicas('api'))}-6 tasks`);
    for (const [us, sa] of [monthly('Fargate API'), monthly('CloudWatch', 'X-Ray')]) {
      expect(us).not.toBe('$0');
      expect(awsMermaid).toContain(`${us}/month`);
      expect(aws).toContain(`${us} | ${sa}`);
    }
  });
});
