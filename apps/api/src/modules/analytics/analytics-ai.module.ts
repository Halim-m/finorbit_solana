import { Module } from '@nestjs/common';
import { DeepSeekChatModel } from './infrastructure/deepseek-chat-model.js';
import { CHAT_MODEL } from './ports/chat-model.js';

/** The chat model both halves of the analytics use (plain-English rules, AI token labels). Tests override CHAT_MODEL. */
@Module({ providers: [{ provide: CHAT_MODEL, useClass: DeepSeekChatModel }], exports: [CHAT_MODEL] })
export class AnalyticsAiModule {}
