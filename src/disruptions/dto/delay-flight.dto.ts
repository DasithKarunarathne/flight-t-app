import { IsInt, IsNotEmpty, IsString, MaxLength, Min } from 'class-validator';

export class DelayFlightDto {
  @IsInt()
  @Min(1)
  minutes!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}
