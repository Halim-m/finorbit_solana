import { Injectable } from '@nestjs/common';
import type { DomainEvents, EventBus, EventType } from './events.js';

type Handler<T extends EventType> = (payload: DomainEvents[T]) => Promise<void>;

@Injectable()
export class InProcessEventBus implements EventBus {
  private readonly handlers = new Map<EventType, Handler<EventType>[]>();

  on<T extends EventType>(type: T, handler: Handler<T>): void {
    const list = this.handlers.get(type) ?? [];
    list.push(handler as Handler<EventType>);
    this.handlers.set(type, list);
  }

  async emit<T extends EventType>(type: T, payload: DomainEvents[T]): Promise<void> {
    for (const handler of this.handlers.get(type) ?? []) await handler(payload);
  }
}
