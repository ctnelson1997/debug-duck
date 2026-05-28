import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize';

export class ClassSettings extends Model<
  InferAttributes<ClassSettings>,
  InferCreationAttributes<ClassSettings>
> {
  declare classId: number;
  declare model: string;
  declare systemPromptAddendum: string;
  declare rateLimitPerPeriod: number | null;
  declare periodSeconds: number;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

export function initClassSettings(sequelize: Sequelize): typeof ClassSettings {
  ClassSettings.init(
    {
      classId: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true },
      model: { type: DataTypes.STRING(64), allowNull: false },
      systemPromptAddendum: { type: DataTypes.TEXT, allowNull: false, defaultValue: '' },
      rateLimitPerPeriod: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      periodSeconds: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 86_400 },
      createdAt: DataTypes.DATE,
      updatedAt: DataTypes.DATE,
    },
    { sequelize, tableName: 'class_settings', underscored: true },
  );
  return ClassSettings;
}
