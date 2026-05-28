import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize';

export class AssignmentMaterial extends Model<
  InferAttributes<AssignmentMaterial>,
  InferCreationAttributes<AssignmentMaterial>
> {
  declare id: CreationOptional<number>;
  declare assignmentId: number;
  declare filename: string;
  declare mime: string;
  declare sizeBytes: number;
  declare storageKey: string;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

export function initAssignmentMaterial(sequelize: Sequelize): typeof AssignmentMaterial {
  AssignmentMaterial.init(
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      assignmentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      filename: { type: DataTypes.STRING(255), allowNull: false },
      mime: { type: DataTypes.STRING(120), allowNull: false },
      sizeBytes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      storageKey: { type: DataTypes.STRING(512), allowNull: false },
      createdAt: DataTypes.DATE,
      updatedAt: DataTypes.DATE,
    },
    {
      sequelize,
      tableName: 'assignment_materials',
      underscored: true,
      indexes: [{ fields: ['assignment_id'] }],
    },
  );
  return AssignmentMaterial;
}
