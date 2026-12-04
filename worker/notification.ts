// 通知のメールの生の MIME を組み立てる。依存を足さないために自前で書く。
// 設計の置き場所: ~/Joifup/notes/document/044-joifup-site-build-spec.md の 2026-12-04 の追記、fde の notes/document/172-contact-to-cloudflare-email-sending-spec 判断1〜3。
import { CONTACT_KINDS, isContactEmail, type ContactKind } from "../src/scripts/contact-api";
import { oneLine } from "./shared";

export interface Inquiry {
  name: string;
  email: string;
  kind: ContactKind;
  message: string;
}

export const FROM_ADDRESS = "form@joifup.com";
export const FROM_NAME = "サイトの相談フォーム";
// 本文の To: は受信したアドレスにする。Gmail の「受信したアドレスから返信」で、返信の差出人が自動でこのアドレスになるため。届け先（EmailMessage の to）は秘密 NOTIFY_TO。
export const HEADER_TO = "contact@joifup.com";

function base64(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

// RFC 2047 の encoded-word は1つ75文字まで。UTF-8 で45バイトずつなら Base64 で60文字になり、前後の印を足しても収まる。文字の途中では切らない。
function encodeWords(text: string): string {
  const words: string[] = [];
  let chunk = "";
  for (const ch of text) {
    if (new TextEncoder().encode(chunk + ch).length > 45) {
      words.push(chunk);
      chunk = "";
    }
    chunk += ch;
  }
  if (chunk !== "") words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${base64(w)}?=`).join("\r\n ");
}

function bodyText(i: Inquiry): string {
  // 利用者が自由に書ける内容は最後に置く。上の行を本文から偽装できないようにするため。
  return [`お名前: ${oneLine(i.name).trim()}`, `メール: ${i.email}`, `ご相談の種類: ${CONTACT_KINDS[i.kind]}`, "", "ご相談の内容:", i.message.trim()].join("\n");
}

export function buildNotification(inquiry: Inquiry, to: string, meta: { date: Date; messageId: string }): string {
  if (!isContactEmail(inquiry.email)) throw new Error("返信先の形が合わない");
  if (!isContactEmail(to)) throw new Error("宛先の形が合わない");
  // ヘッダの値は ASCII だけにする。ASCII でない返信先は Reply-To に載せず、本文の「メール:」の行にだけ残す。
  const replyTo = /^[\x21-\x7e]+$/.test(inquiry.email) ? [`Reply-To: <${inquiry.email}>`] : [];
  const body = base64(bodyText(inquiry)).replace(/.{1,76}/g, "$&\r\n").trimEnd();
  return [
    `From: ${encodeWords(FROM_NAME)} <${FROM_ADDRESS}>`,
    `To: <${HEADER_TO}>`,
    ...replyTo,
    // buildNotification は export されていて、呼び出し側が整形済みとは限らないので、ここでも改行と制御文字を取り除く。
    `Subject: ${encodeWords(`サイトからの相談（${CONTACT_KINDS[inquiry.kind]}）: ${oneLine(inquiry.name).trim()}`)}`,
    `Date: ${meta.date.toUTCString()}`,
    `Message-ID: <${meta.messageId}@joifup.com>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    body,
  ].join("\r\n");
}
