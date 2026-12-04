// Workers の cloudflare:email の EmailMessage の偽物。受け取った値をそのまま持つ。
export class EmailMessage {
  constructor(
    readonly from: string,
    readonly to: string,
    readonly raw: string,
  ) {}
}
