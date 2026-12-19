import { IsNotEmpty, IsString } from 'class-validator';

export class PayWithVoucherDto {
  @IsString()
  @IsNotEmpty()
  voucherCode!: string;
}
