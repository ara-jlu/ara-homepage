// 本文を上限バイトまでしか読まない。超えたら読むのをやめて null を返す（大きな本文で CPU を使わされないため）。
export async function readCapped(request: Request, maxBytes: number): Promise<string | null> {
  if (request.body === null) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

// 件名と1行の欄から除く文字: 制御文字・書式文字（ゼロ幅・方向指定）・行区切りと段落区切り。
const LINE_STRIP = /[\p{C}\p{Zl}\p{Zp}]/gu;
export const oneLine = (value: string): string => value.replace(LINE_STRIP, "");
