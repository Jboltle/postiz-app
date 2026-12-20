import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { User } from '@prisma/client';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { AppSettingsRepository } from '@gitroom/nestjs-libraries/database/prisma/app-settings/app-settings.repository';
import {
  allowedAppKeys,
  appKeyGroups,
} from '@gitroom/nestjs-libraries/database/prisma/app-settings/app-settings.keys';

const REFRESH_MS = 60_000;

// Jboltle fork: keys entered in Settings > App Keys are kept in the database
// and copied into process.env, so the providers that read process.env pick
// them up without anyone editing the hosting provider's variables.
// The backend and the orchestrator both load DatabaseModule, so both apply them.
@Injectable()
export class AppSettingsService implements OnModuleInit, OnModuleDestroy {
  private readonly _logger = new Logger(AppSettingsService.name);
  // the value each key had in the environment before the database overrode it
  private readonly _original = new Map<string, string | undefined>();
  private _timer?: NodeJS.Timeout;

  constructor(private _appSettingsRepository: AppSettingsRepository) {}

  async onModuleInit() {
    await this.applyToEnv();
    this._timer = setInterval(() => {
      this.applyToEnv().catch((err) =>
        this._logger.error(`Could not refresh app keys: ${err?.message}`)
      );
    }, REFRESH_MS);
    this._timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this._timer);
  }

  async applyToEnv() {
    const rows = await this._appSettingsRepository.list();
    const stored = new Set<string>();
    for (const row of rows) {
      if (!allowedAppKeys.has(row.key)) {
        continue;
      }
      stored.add(row.key);
      if (!this._original.has(row.key)) {
        this._original.set(row.key, process.env[row.key]);
      }
      process.env[row.key] = AuthService.fixedDecryption(row.value);
    }

    // a key removed from the page goes back to its environment value
    for (const [key, value] of this._original) {
      if (stored.has(key)) {
        continue;
      }
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
      this._original.delete(key);
    }
  }

  async canManage(user: User) {
    if (user?.isSuperAdmin) {
      return true;
    }
    const first = await this._appSettingsRepository.firstUser();
    return !!first && first.id === user?.id;
  }

  async list() {
    const rows = await this._appSettingsRepository.list();
    const inDb = new Set(rows.map((p) => p.key));
    return appKeyGroups.map((group) => ({
      ...group,
      fields: group.fields.map((field) => {
        const fromEnv = this._original.has(field.key)
          ? this._original.get(field.key)
          : process.env[field.key];
        return {
          ...field,
          source: inDb.has(field.key) ? 'settings' : fromEnv ? 'environment' : 'none',
          preview: this.preview(process.env[field.key], field.secret),
        };
      }),
    }));
  }

  async save(values: Record<string, string | null>) {
    for (const [key, value] of Object.entries(values)) {
      if (!allowedAppKeys.has(key)) {
        continue;
      }
      const trimmed = (value ?? '').trim();
      if (!trimmed) {
        await this._appSettingsRepository.delete(key);
        continue;
      }
      await this._appSettingsRepository.upsert(
        key,
        AuthService.fixedEncryption(trimmed)
      );
    }
    await this.applyToEnv();
  }

  private preview(value: string | undefined, secret: boolean) {
    if (!value) {
      return '';
    }
    if (!secret) {
      return value;
    }
    return value.length <= 4 ? '••••' : `••••${value.slice(-4)}`;
  }
}
