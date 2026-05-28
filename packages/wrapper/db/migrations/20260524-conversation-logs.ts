import { DataTypes, QueryInterface } from 'sequelize';

export const up = async ({ context: q }: { context: QueryInterface }) => {
  await q.createTable('conversations', {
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
    client_id: { type: DataTypes.STRING(64), allowNull: false },
    started_at: { type: DataTypes.DATE, allowNull: false },
    last_message_at: { type: DataTypes.DATE, allowNull: false },
    message_count: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    created_at: { type: DataTypes.DATE, allowNull: false },
    updated_at: { type: DataTypes.DATE, allowNull: false },
  });
  await q.addIndex('conversations', ['student_id', 'client_id'], { unique: true });

  await q.createTable('messages', {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    conversation_id: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      references: { model: 'conversations', key: 'id' },
      onDelete: 'CASCADE',
    },
    role: { type: DataTypes.ENUM('student', 'duck'), allowNull: false },
    content: { type: DataTypes.TEXT, allowNull: false },
    tokens_in: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    tokens_out: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    model: { type: DataTypes.STRING(64), allowNull: true },
    created_at: { type: DataTypes.DATE, allowNull: false },
    updated_at: { type: DataTypes.DATE, allowNull: false },
  });
  await q.addIndex('messages', ['conversation_id', 'created_at']);

  await q.createTable('usage_records', {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    class_id: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      references: { model: 'classes', key: 'id' },
      onDelete: 'CASCADE',
    },
    student_id: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      references: { model: 'students', key: 'id' },
      onDelete: 'CASCADE',
    },
    conversation_id: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
      references: { model: 'conversations', key: 'id' },
      onDelete: 'SET NULL',
    },
    tokens_in: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    tokens_out: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    cost_cents: { type: DataTypes.INTEGER, allowNull: true },
    model: { type: DataTypes.STRING(64), allowNull: false },
    created_at: { type: DataTypes.DATE, allowNull: false },
    updated_at: { type: DataTypes.DATE, allowNull: false },
  });
  await q.addIndex('usage_records', ['class_id', 'created_at']);
  await q.addIndex('usage_records', ['student_id', 'created_at']);
};

export const down = async ({ context: q }: { context: QueryInterface }) => {
  await q.dropTable('usage_records');
  await q.dropTable('messages');
  await q.dropTable('conversations');
};
