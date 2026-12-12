import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import type { ConnectExchangeBody, ExchangeList, ExchangeName, ExchangeStatsList, ExchangeTradeDays, ExchangeView } from '@finscope/contracts';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { tradeBand } from '../domain/bands.js';
import { EXCHANGE_APIS, EXCHANGE_REPOSITORY, SECRET_BOX, type Credentials, type ExchangeApi, type ExchangeApis, type ExchangeRepository, type SecretBox, type StoredConnection } from '../ports/exchange-ports.js';

const ALL: ExchangeName[] = ['binance', 'okx', 'bybit', 'coinbase'];

@Injectable()
export class Exchanges implements OnModuleInit {
  constructor(
    @Inject(EXCHANGE_REPOSITORY) private readonly repo: ExchangeRepository,
    @Inject(EXCHANGE_APIS) private readonly apis: ExchangeApis,
    @Inject(SECRET_BOX) private readonly box: SecretBox,
    @Inject(EVENT_BUS) private readonly events: EventBus,
  ) {}

  onModuleInit(): void {
    this.events.on('account.deleted', ({ userId }) => this.repo.deleteForUser(userId));
    this.events.on('account.merged', ({ fromUserId, intoUserId }) => this.repo.moveAccount(fromUserId, intoUserId));
  }

  private view(c: StoredConnection): ExchangeView {
    return {
      exchange: c.exchange, keyHint: c.keyHint, status: c.status, lastSyncAt: c.lastSyncAt?.toISOString() ?? null,
      trades: tradeBand(c.tradeCount), assets: c.assets, supported: this.apis.forExchange(c.exchange) !== null,
    };
  }

  async list(userId: number): Promise<ExchangeList> {
    return { exchanges: (await this.repo.list(userId)).map((c) => this.view(c)), supported: this.box.configured() ? this.apis.supported() : [] };
  }

  private adapter(exchange: ExchangeName): ExchangeApi {
    if (!this.box.configured()) throw new DomainError('unavailable', 'exchanges_unavailable');
    const api = this.apis.forExchange(exchange);
    if (!api) throw new DomainError('unavailable', 'exchange_not_supported');
    return api;
  }

  /** Checks the key can only read, seals it, stores it and reads the history once. The key is never logged or returned. */
  async connect(userId: number, body: ConnectExchangeBody): Promise<ExchangeView> {
    const api = this.adapter(body.exchange);
    const credentials: Credentials = { apiKey: body.apiKey, apiSecret: body.apiSecret, passphrase: body.passphrase };
    const keyFingerprint = this.box.fingerprint(body.exchange, body.apiKey);
    const owner = await this.repo.fingerprintOwner(body.exchange, keyFingerprint);
    if (owner !== null && owner !== userId) throw new DomainError('conflict', 'key_in_use');
    const verdict = await api.verify(credentials);
    if (!verdict.ok) throw new DomainError(verdict.reason === 'not_read_only' ? 'forbidden' : 'invalid', verdict.reason);
    await this.repo.upsert({
      userId, exchange: body.exchange, keyHint: body.apiKey.slice(-4), sealedKey: this.box.seal(body.apiKey),
      sealedSecret: this.box.seal(body.apiSecret), sealedPassphrase: body.passphrase ? this.box.seal(body.passphrase) : null,
      keyFingerprint,
    });
    return this.sync(userId, body.exchange);
  }

  async sync(userId: number, exchange: ExchangeName): Promise<ExchangeView> {
    const stored = await this.repo.find(userId, exchange);
    if (!stored) throw new DomainError('not_found', 'exchange_not_connected');
    const api = this.adapter(exchange);
    const credentials: Credentials = {
      apiKey: this.box.open(stored.sealedKey), apiSecret: this.box.open(stored.sealedSecret),
      passphrase: stored.sealedPassphrase ? this.box.open(stored.sealedPassphrase) : undefined,
    };
    // a connection made before keys were fingerprinted gets its fingerprint now; one already on another account goes
    if (!stored.keyFingerprint) {
      const fingerprint = this.box.fingerprint(exchange, credentials.apiKey);
      const owner = await this.repo.fingerprintOwner(exchange, fingerprint);
      if (owner !== null && owner !== userId) {
        await this.repo.remove(userId, exchange);
        throw new DomainError('conflict', 'key_in_use');
      }
      await this.repo.setFingerprint(userId, exchange, fingerprint);
    }
    try {
      // a key that gained trading rights since it was connected is dropped, not used
      const verdict = await api.verify(credentials);
      if (!verdict.ok) {
        await this.repo.remove(userId, exchange);
        throw new DomainError('forbidden', verdict.reason);
      }
      await this.repo.saveSummary(userId, exchange, await api.summarize(credentials));
    } catch (e) {
      if (e instanceof DomainError && e.kind === 'forbidden') throw e;
      await this.repo.markError(userId, exchange);
      throw e instanceof DomainError ? e : new DomainError('unavailable', 'exchange_unreachable');
    }
    return this.view((await this.repo.find(userId, exchange))!);
  }

  async disconnect(userId: number, exchange: ExchangeName): Promise<void> {
    await this.repo.remove(userId, exchange);
  }

  async stats(): Promise<ExchangeStatsList> {
    return { stats: (await this.repo.stats()).map((s) => ({ ...s, syncedAt: s.syncedAt.toISOString() })) };
  }

  async tradeDays(): Promise<ExchangeTradeDays> {
    return { days: await this.repo.tradeDays() };
  }

  static readonly ALL = ALL;
}
