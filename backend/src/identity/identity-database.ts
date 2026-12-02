import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import type { PrismaClient } from '../generated/prisma/client';
import { unavailable } from './identity-errors';

export function createIdentityClient(connectionString: string, max?: number): PrismaClient {
  // Keep the generated runtime client lazy so process liveness needs no database setup.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PrismaClient: Client } = require('../generated/prisma/client') as typeof import('../generated/prisma/client');
  return new Client({ adapter: new PrismaPg({ connectionString, connectionTimeoutMillis: 2_000, max }) });
}

@Injectable()
export class IdentityDatabase implements OnModuleDestroy {
  private client?: PrismaClient;

  getClient(): PrismaClient {
    if (this.client) return this.client;
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw unavailable();
    this.client = createIdentityClient(connectionString);
    return this.client;
  }

  async onModuleDestroy(): Promise<void> {
    await this.client?.$disconnect();
  }
}
