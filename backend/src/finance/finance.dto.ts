import { IsBoolean, IsString } from 'class-validator';

/** PayU simulator result (only used when PAYU_KEY/PAYU_SALT are not configured). */
export class SimulatePaymentDto {
  /** Transaction id returned by POST /payments/:orderId/initiate */
  @IsString() txnid!: string;
  @IsBoolean() success!: boolean;
}
