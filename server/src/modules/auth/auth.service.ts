import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcryptjs';
import { Model, Types } from 'mongoose';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';
import { User, UserDocument } from './schemas/user.schema';
import type { AuthResponse, AuthTokens, User as IUser } from '@workflow-builder/shared';

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @Inject(JwtService) private readonly jwtService: JwtService,
    @Inject(ConfigService) private readonly configService: ConfigService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResponse> {
    const existing = await this.userModel.findOne({
      email: dto.email.toLowerCase().trim(),
    });

    if (existing) {
      throw new ConflictException('A user with this email already exists');
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(dto.password, salt);

    const user = new this.userModel({
      email: dto.email.toLowerCase().trim(),
      password: hashedPassword,
      name: dto.name.trim(),
    });

    await user.save();

    const userDTO = this.formatUserDTO(user);
    const tokens = await this.generateTokens(userDTO.id, userDTO.email);

    return {
      user: userDTO,
      tokens,
    };
  }

  async login(dto: LoginDto): Promise<AuthResponse> {
    const user = await this.userModel.findOne({
      email: dto.email.toLowerCase().trim(),
    });

    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const isMatch = await bcrypt.compare(dto.password, user.password);
    if (!isMatch) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const userDTO = this.formatUserDTO(user);
    const tokens = await this.generateTokens(userDTO.id, userDTO.email);

    return {
      user: userDTO,
      tokens,
    };
  }

  async refreshToken(dto: RefreshTokenDto): Promise<AuthTokens> {
    const refreshSecret = this.configService.get<string>(
      'jwt.refreshSecret',
      'your-refresh-secret-change-me',
    );

    let payload: { sub?: string; email?: string };
    try {
      payload = this.jwtService.verify<{ sub?: string; email?: string }>(dto.refreshToken, {
        secret: refreshSecret,
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (!payload?.sub || !Types.ObjectId.isValid(payload.sub)) {
      throw new UnauthorizedException('Invalid token payload');
    }

    const user = await this.userModel.findById(payload.sub);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    const userId = user._id.toString();
    return this.generateTokens(userId, user.email);
  }

  async logout(_userId: string): Promise<void> {
    // Session / token revocation hook
    return;
  }

  async getProfile(userId: string): Promise<IUser> {
    if (!Types.ObjectId.isValid(userId)) {
      throw new NotFoundException('User not found');
    }

    const user = await this.userModel.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    return this.formatUserDTO(user);
  }

  private formatUserDTO(user: UserDocument | User): IUser {
    if (typeof user.toDTO === 'function') {
      return user.toDTO();
    }
    const doc = user as unknown as {
      _id?: Types.ObjectId;
      id?: string;
      email: string;
      name: string;
      createdAt?: Date | string;
      updatedAt?: Date | string;
    };
    const id = doc.id || (doc._id ? doc._id.toString() : '');
    return {
      id,
      email: doc.email,
      name: doc.name,
      createdAt: doc.createdAt
        ? new Date(doc.createdAt).toISOString()
        : new Date().toISOString(),
      updatedAt: doc.updatedAt
        ? new Date(doc.updatedAt).toISOString()
        : new Date().toISOString(),
    };
  }

  private async generateTokens(userId: string, email: string): Promise<AuthTokens> {
    const accessSecret = this.configService.get<string>(
      'jwt.accessSecret',
      'your-access-secret-change-me',
    );
    const refreshSecret = this.configService.get<string>(
      'jwt.refreshSecret',
      'your-refresh-secret-change-me',
    );
    const accessExpiry = this.configService.get<string>(
      'jwt.accessExpiry',
      '15m',
    );
    const refreshExpiry = this.configService.get<string>(
      'jwt.refreshExpiry',
      '7d',
    );

    const payload = { sub: userId, email };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(payload, {
        secret: accessSecret,
        expiresIn: accessExpiry as `${number}${'s' | 'm' | 'h' | 'd'}` | number,
      }),
      this.jwtService.signAsync(payload, {
        secret: refreshSecret,
        expiresIn: refreshExpiry as `${number}${'s' | 'm' | 'h' | 'd'}` | number,
      }),
    ]);

    return {
      accessToken,
      refreshToken,
    };
  }
}
