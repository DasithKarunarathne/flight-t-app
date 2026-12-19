import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class NotifyPassengersDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  message!: string;
}
