import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize';

export type StudentStatus = 'invited' | 'active' | 'unrostered';

export class Student extends Model<InferAttributes<Student>, InferCreationAttributes<Student>> {
  declare id: CreationOptional<number>;
  declare classId: number;
  declare name: string;
  declare email: string | null;
  declare externalId: string | null;
  declare status: StudentStatus;
  declare lastActiveAt: Date | null;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

export function initStudent(sequelize: Sequelize): typeof Student {
  Student.init(
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      classId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      name: { type: DataTypes.STRING(255), allowNull: false },
      email: { type: DataTypes.STRING(255), allowNull: true },
      externalId: { type: DataTypes.STRING(255), allowNull: true },
      status: {
        type: DataTypes.ENUM('invited', 'active', 'unrostered'),
        allowNull: false,
        defaultValue: 'invited',
      },
      lastActiveAt: { type: DataTypes.DATE, allowNull: true },
      createdAt: DataTypes.DATE,
      updatedAt: DataTypes.DATE,
    },
    { sequelize, tableName: 'students', underscored: true },
  );
  return Student;
}
