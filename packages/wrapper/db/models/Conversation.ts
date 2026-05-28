import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize';

export class Conversation extends Model<
  InferAttributes<Conversation>,
  InferCreationAttributes<Conversation>
> {
  declare id: CreationOptional<number>;
  declare studentId: number;
  declare classId: number;
  declare clientId: string;
  declare assignmentId: number | null;
  declare startedAt: Date;
  declare lastMessageAt: Date;
  declare messageCount: CreationOptional<number>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

export function initConversation(sequelize: Sequelize): typeof Conversation {
  Conversation.init(
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      studentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      classId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      clientId: { type: DataTypes.STRING(64), allowNull: false },
      assignmentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      startedAt: { type: DataTypes.DATE, allowNull: false },
      lastMessageAt: { type: DataTypes.DATE, allowNull: false },
      messageCount: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      createdAt: DataTypes.DATE,
      updatedAt: DataTypes.DATE,
    },
    {
      sequelize,
      tableName: 'conversations',
      underscored: true,
      indexes: [{ unique: true, fields: ['student_id', 'client_id'] }],
    },
  );
  return Conversation;
}
