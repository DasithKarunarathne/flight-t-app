import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class SpecialRequestDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  body!: string;
}
