import { randomBytes } from 'node:crypto';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';

// Never sign sessions with a public example key, including on older installs.
const configured = process.env.JWT_ACCESS_SECRET?.trim();
const secret = configured && !['destraba_dev_access_secret', 'cambia_este_secreto_access_jwt_destraba_2026'].includes(configured)
  ? configured
  : randomBytes(48).toString('hex');

@Module({
  imports: [
    JwtModule.register({
      global: true,
      secret,
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, RolesGuard],
  exports: [AuthService, JwtAuthGuard, RolesGuard],
})
export class AuthModule {}
