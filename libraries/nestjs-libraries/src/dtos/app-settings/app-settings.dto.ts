import { IsDefined, IsObject } from 'class-validator';

export class AppSettingsDto {
  // key: an allowed environment variable name, value: the new value, or an
  // empty string / null to remove it and fall back to the environment
  @IsDefined()
  @IsObject()
  values: Record<string, string | null>;
}
