import { IsInt, IsNotEmpty, IsString, Min } from 'class-validator';

/** The upper limit comes from docs/policy.json and is checked in the service. */
export class AddBaggageDto {
  @IsString()
  @IsNotEmpty()
  traveller!: string;

  @IsInt()
  @Min(1)
  pieces!: number;
}
