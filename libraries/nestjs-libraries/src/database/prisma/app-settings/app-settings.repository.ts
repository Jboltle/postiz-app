import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { Injectable } from '@nestjs/common';

@Injectable()
export class AppSettingsRepository {
  constructor(
    private _appSetting: PrismaRepository<'appSetting'>,
    private _user: PrismaRepository<'user'>
  ) {}

  list() {
    return this._appSetting.model.appSetting.findMany({
      select: { key: true, value: true, updatedAt: true },
    });
  }

  upsert(key: string, value: string) {
    return this._appSetting.model.appSetting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
      select: { key: true },
    });
  }

  delete(key: string) {
    return this._appSetting.model.appSetting.deleteMany({
      where: { key },
    });
  }

  // The instance owner is the first account that registered
  firstUser() {
    return this._user.model.user.findFirst({
      where: { deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
  }
}
