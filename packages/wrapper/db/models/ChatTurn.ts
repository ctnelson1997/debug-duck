import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize';

// Phase 2 — a minimal per-turn log so we can rate-limit per student. Phase 3
// will extend this with conversations + messages + usage records; for now we
// just need a timestamp per chat call.
export class ChatTurn extends Model<InferAttributes<ChatTurn>, InferCreationAttributes<ChatTurn>> {
  declare id: CreationOptional<number>;
  declare studentId: number;
  declare classId: number;
  declare assignmentId: number | null;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

export function initChatTurn(sequelize: Sequelize): typeof ChatTurn {
  ChatTurn.init(
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      studentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      classId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      assignmentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      createdAt: DataTypes.DATE,
      updatedAt: DataTypes.DATE,
    },
    { sequelize, tableName: 'chat_turns', underscored: true },
  );
  return ChatTurn;
}
