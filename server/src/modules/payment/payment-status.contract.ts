/**
 * 支付状态查询契约（只读）。
 *
 * 实现方只能查询交易状态，**绝不创建、关闭或退款交易**。
 * 单独放在 payment 域，避免支付模块反向依赖业务模块。
 */
export type RemotePayState = 'PAID' | 'NOT_PAID' | 'UNKNOWN';

export abstract class PaymentStatusQuery {
  abstract queryReadOnly(paymentRecordId: string): Promise<RemotePayState>;
}
