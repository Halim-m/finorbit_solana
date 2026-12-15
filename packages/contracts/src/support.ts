import { z } from 'zod';
import { LocalizedText } from './campaigns.js';

export const SupportKind = z.enum(['data_correction', 'complaint', 'suggestion', 'other']);
export const SupportStatus = z.enum(['open', 'reviewing', 'resolved', 'rejected']);

/** A request, complaint or suggestion; for a wrong token label the token, network and transaction help the team check it. */
export const SupportBody = z.object({
  kind: SupportKind,
  token: z.string().trim().max(60).optional(),
  network: z.string().trim().max(30).optional(),
  txHash: z.string().trim().regex(/^[1-9A-HJ-NP-Za-km-z]{64,90}$/).optional(), // a Solana transaction signature (base58)
  message: z.string().trim().min(10).max(2000),
});
export type SupportBody = z.infer<typeof SupportBody>;

export const SupportItem = z.object({
  id: z.number().int(),
  kind: SupportKind,
  status: SupportStatus,
  token: z.string().nullable(),
  network: z.string().nullable(),
  txHash: z.string().nullable(),
  message: z.string(),
  reply: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SupportItem = z.infer<typeof SupportItem>;
export const SupportList = z.object({ requests: z.array(SupportItem) });
export type SupportList = z.infer<typeof SupportList>;

export const AdminSupportItem = SupportItem.extend({ userId: z.number().int(), who: z.string().nullable() });
export type AdminSupportItem = z.infer<typeof AdminSupportItem>;
export const AdminSupportList = z.object({ requests: z.array(AdminSupportItem) });
export type AdminSupportList = z.infer<typeof AdminSupportList>;
export const SupportReplyBody = z.object({ status: SupportStatus, reply: z.string().trim().max(2000).optional() });
export type SupportReplyBody = z.infer<typeof SupportReplyBody>;

export const NotificationItem = z.object({
  id: z.number().int(),
  kind: z.string(),
  title: LocalizedText,
  body: LocalizedText,
  link: z.string().nullable(),
  read: z.boolean(),
  createdAt: z.string(),
});
export type NotificationItem = z.infer<typeof NotificationItem>;
export const NotificationList = z.object({ unread: z.number().int(), notifications: z.array(NotificationItem) });
export type NotificationList = z.infer<typeof NotificationList>;
