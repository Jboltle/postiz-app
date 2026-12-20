import { Body, Controller, Get, HttpException, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { AppSettingsService } from '@gitroom/nestjs-libraries/database/prisma/app-settings/app-settings.service';
import { AppSettingsDto } from '@gitroom/nestjs-libraries/dtos/app-settings/app-settings.dto';

@ApiTags('App Settings')
@Controller('/app-settings')
export class AppSettingsController {
  constructor(private _appSettingsService: AppSettingsService) {}

  private async assertOwner(user: User) {
    if (!(await this._appSettingsService.canManage(user))) {
      throw new HttpException('Unauthorized', 400);
    }
  }

  @Get('/can-manage')
  async canManage(@GetUserFromRequest() user: User) {
    return { canManage: await this._appSettingsService.canManage(user) };
  }

  @Get('/')
  async list(@GetUserFromRequest() user: User) {
    await this.assertOwner(user);
    return this._appSettingsService.list();
  }

  @Put('/')
  async save(@GetUserFromRequest() user: User, @Body() body: AppSettingsDto) {
    await this.assertOwner(user);
    await this._appSettingsService.save(body.values);
    return { success: true };
  }
}
