import {
  CreationOptional,
  DataTypes,
  InferAttributes,
  InferCreationAttributes,
  Model,
  Sequelize,
} from 'sequelize';

export type SubscriptionStatus =
  | 'none'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'incomplete'
  | 'incomplete_expired'
  | 'unpaid'
  | 'paused';

/**
 * One row per teacher who has ever touched Stripe. Holds both Stripe-side
 * identifiers (customer_id, subscription_id) and a mirror of the subscription's
 * latest state — kept current by the webhook handler.
 */
export class Billing extends Model<InferAttributes<Billing>, InferCreationAttributes<Billing>> {
  declare teacherId: number;
  declare stripeCustomerId: string | null;
  declare stripeSubscriptionId: string | null;
  declare status: SubscriptionStatus;
  declare planLabel: string | null;
  declare seatsPurchased: number;
  declare currentPeriodStart: Date | null;
  declare currentPeriodEnd: Date | null;
  declare cancelAtPeriodEnd: boolean;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

export function initBilling(sequelize: Sequelize): typeof Billing {
  Billing.init(
    {
      teacherId: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true },
      stripeCustomerId: { type: DataTypes.STRING(64), allowNull: true, unique: true },
      stripeSubscriptionId: { type: DataTypes.STRING(64), allowNull: true, unique: true },
      status: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'none' },
      planLabel: { type: DataTypes.STRING(120), allowNull: true },
      seatsPurchased: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      currentPeriodStart: { type: DataTypes.DATE, allowNull: true },
      currentPeriodEnd: { type: DataTypes.DATE, allowNull: true },
      cancelAtPeriodEnd: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      createdAt: DataTypes.DATE,
      updatedAt: DataTypes.DATE,
    },
    { sequelize, tableName: 'billing', underscored: true },
  );
  return Billing;
}
