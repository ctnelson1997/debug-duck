import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize';

export class UsageRecord extends Model<
  InferAttributes<UsageRecord>,
  InferCreationAttributes<UsageRecord>
> {
  declare id: CreationOptional<number>;
  declare classId: number;
  declare studentId: number;
  declare conversationId: number | null;
  declare tokensIn: number;
  declare tokensOut: number;
  declare costCents: number | null;
  declare model: string;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

export function initUsageRecord(sequelize: Sequelize): typeof UsageRecord {
  UsageRecord.init(
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      classId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      studentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      conversationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      tokensIn: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      tokensOut: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      costCents: { type: DataTypes.INTEGER, allowNull: true },
      model: { type: DataTypes.STRING(64), allowNull: false },
      createdAt: DataTypes.DATE,
      updatedAt: DataTypes.DATE,
    },
    {
      sequelize,
      tableName: 'usage_records',
      underscored: true,
      indexes: [
        { fields: ['class_id', 'created_at'] },
        { fields: ['student_id', 'created_at'] },
      ],
    },
  );
  return UsageRecord;
}
