import { DataTypes, QueryInterface } from 'sequelize';

export const up = async ({ context: q }: { context: QueryInterface }) => {
  await q.createTable('billing', {
    teacher_id: {
      type: DataTypes.INTEGER.UNSIGNED,
      primaryKey: true,
      references: { model: 'teachers', key: 'id' },
      onDelete: 'CASCADE',
    },
    stripe_customer_id: { type: DataTypes.STRING(64), allowNull: true, unique: true },
    stripe_subscription_id: { type: DataTypes.STRING(64), allowNull: true, unique: true },
    status: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'none' },
    plan_label: { type: DataTypes.STRING(120), allowNull: true },
    seats_purchased: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    current_period_start: { type: DataTypes.DATE, allowNull: true },
    current_period_end: { type: DataTypes.DATE, allowNull: true },
    cancel_at_period_end: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    created_at: { type: DataTypes.DATE, allowNull: false },
    updated_at: { type: DataTypes.DATE, allowNull: false },
  });
};

export const down = async ({ context: q }: { context: QueryInterface }) => {
  await q.dropTable('billing');
};
