import { IsNotEmpty, IsString } from 'class-validator';

export class ChangeFlightDto {
  @IsString()
  @IsNotEmpty()
  from!: string;

  @IsString()
  @IsNotEmpty()
  to!: string;
}
