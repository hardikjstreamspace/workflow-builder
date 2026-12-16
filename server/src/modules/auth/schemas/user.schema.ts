import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import type { User as IUser } from '@workflow-builder/shared';

export type UserDocument = User & Document<Types.ObjectId>;

@Schema({
  timestamps: true,
  toJSON: {
    transform: (_doc, ret: Record<string, unknown>) => {
      ret.id = ret._id ? String(ret._id) : '';
      delete ret._id;
      delete ret.__v;
      delete ret.password;
      return ret;
    },
  },
})
export class User {
  @Prop({
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    index: true,
  })
  email: string;

  @Prop({
    type: String,
    required: true,
    minlength: 6,
  })
  password: string;

  @Prop({
    type: String,
    required: true,
    trim: true,
    maxlength: 100,
  })
  name: string;

  createdAt?: Date;
  updatedAt?: Date;

  toDTO(): IUser {
    const doc = this as unknown as { _id?: Types.ObjectId };
    return {
      id: doc._id ? doc._id.toString() : '',
      email: this.email,
      name: this.name,
      createdAt: this.createdAt ? this.createdAt.toISOString() : new Date().toISOString(),
      updatedAt: this.updatedAt ? this.updatedAt.toISOString() : new Date().toISOString(),
    };
  }
}

export const UserSchema = SchemaFactory.createForClass(User);
UserSchema.loadClass(User);

UserSchema.methods.toDTO = function (this: UserDocument): IUser {
  return {
    id: this._id ? this._id.toString() : '',
    email: this.email,
    name: this.name,
    createdAt: this.createdAt ? this.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: this.updatedAt ? this.updatedAt.toISOString() : new Date().toISOString(),
  };
};
