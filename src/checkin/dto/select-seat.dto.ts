import { Matches } from 'class-validator';

export class SelectSeatDto {
  @Matches(/^\d{1,2}[A-F]$/, { message: 'seat must look like 12C' })
  seat!: string;
}
