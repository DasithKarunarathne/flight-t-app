import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CancelFlightDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}
