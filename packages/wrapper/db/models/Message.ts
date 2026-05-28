import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize';

export type MessageRole = 'student' | 'duck';

export class Message extends Model<InferAttributes<Message>, InferCreationAttributes<Message>> {
  declare id: CreationOptional<number>;
  declare conversationId: number;
  declare role: MessageRole;
  declare content: string;
  declare tokensIn: number | null;
  declare tokensOut: number | null;
  declare model: string | null;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

export function initMessage(sequelize: Sequelize): typeof Message {
  Message.init(
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      conversationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      role: { type: DataTypes.ENUM('student', 'duck'), allowNull: false },
      content: { type: DataTypes.TEXT, allowNull: false },
      tokensIn: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      tokensOut: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      model: { type: DataTypes.STRING(64), allowNull: true },
      createdAt: DataTypes.DATE,
      updatedAt: DataTypes.DATE,
    },
    {
      sequelize,
      tableName: 'messages',
      underscored: true,
      indexes: [{ fields: ['conversation_id', 'created_at'] }],
    },
  );
  return Message;
}
