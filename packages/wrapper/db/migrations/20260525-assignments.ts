import { DataTypes, QueryInterface } from 'sequelize';

export const up = async ({ context: q }: { context: QueryInterface }) => {
  await q.createTable('assignments', {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    class_id: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      references: { model: 'classes', key: 'id' },
      onDelete: 'CASCADE',
    },
    name: { type: DataTypes.STRING(120), allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: false, defaultValue: '' },
    archived_at: { type: DataTypes.DATE, allowNull: true },
    created_at: { type: DataTypes.DATE, allowNull: false },
    updated_at: { type: DataTypes.DATE, allowNull: false },
  });
  await q.addIndex('assignments', ['class_id']);

  await q.createTable('assignment_materials', {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    assignment_id: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      references: { model: 'assignments', key: 'id' },
      onDelete: 'CASCADE',
    },
    filename: { type: DataTypes.STRING(255), allowNull: false },
    mime: { type: DataTypes.STRING(120), allowNull: false },
    size_bytes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    storage_key: { type: DataTypes.STRING(512), allowNull: false },
    created_at: { type: DataTypes.DATE, allowNull: false },
    updated_at: { type: DataTypes.DATE, allowNull: false },
  });
  await q.addIndex('assignment_materials', ['assignment_id']);

  await q.addColumn('conversations', 'assignment_id', {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: true,
    references: { model: 'assignments', key: 'id' },
    onDelete: 'SET NULL',
  });

  await q.addColumn('chat_turns', 'assignment_id', {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: true,
    references: { model: 'assignments', key: 'id' },
    onDelete: 'SET NULL',
  });
};

export const down = async ({ context: q }: { context: QueryInterface }) => {
  await q.removeColumn('chat_turns', 'assignment_id');
  await q.removeColumn('conversations', 'assignment_id');
  await q.dropTable('assignment_materials');
  await q.dropTable('assignments');
};
