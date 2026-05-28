import { DataTypes, QueryInterface } from 'sequelize';

export const up = async ({ context: q }: { context: QueryInterface }) => {
  await q.createTable('class_settings', {
    class_id: {
      type: DataTypes.INTEGER.UNSIGNED,
      primaryKey: true,
      references: { model: 'classes', key: 'id' },
      onDelete: 'CASCADE',
    },
    model: { type: DataTypes.STRING(64), allowNull: false },
    system_prompt_addendum: { type: DataTypes.TEXT, allowNull: false, defaultValue: '' },
    rate_limit_per_period: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    period_seconds: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 86_400 },
    created_at: { type: DataTypes.DATE, allowNull: false },
    updated_at: { type: DataTypes.DATE, allowNull: false },
  });

  await q.createTable('chat_turns', {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    student_id: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      references: { model: 'students', key: 'id' },
      onDelete: 'CASCADE',
    },
    class_id: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      references: { model: 'classes', key: 'id' },
      onDelete: 'CASCADE',
    },
    created_at: { type: DataTypes.DATE, allowNull: false },
    updated_at: { type: DataTypes.DATE, allowNull: false },
  });

  await q.addIndex('chat_turns', ['student_id', 'created_at']);
};

export const down = async ({ context: q }: { context: QueryInterface }) => {
  await q.dropTable('chat_turns');
  await q.dropTable('class_settings');
};
