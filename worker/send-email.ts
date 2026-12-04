// send_email の束ねで送る。Workers の中でしか動かないので、テストは vitest の alias で cloudflare:email を偽物に差し替える。
// 設計の置き場所: ~/Joifup/notes/document/044-joifup-site-build-spec.md の 2026-12-04 の追記、fde の notes/document/172-contact-to-cloudflare-email-sending-spec 判断1。
import { EmailMessage } from "cloudflare:email";
import type { SendMail } from "./contact";

export interface SendEmailBinding {
  send(message: EmailMessage): Promise<void>;
}

export const viaBinding =
  (binding: SendEmailBinding): SendMail =>
  async (from, to, raw) => {
    await binding.send(new EmailMessage(from, to, raw));
  };
