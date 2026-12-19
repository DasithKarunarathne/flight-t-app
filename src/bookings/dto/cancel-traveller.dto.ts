import { IsNotEmpty, IsString } from 'class-validator';

export class CancelTravellerDto {
  @IsString()
  @IsNotEmpty()
  name!: string;
}
