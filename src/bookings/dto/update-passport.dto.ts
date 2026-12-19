import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class UpdatePassportDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  passportNo!: string;
}
