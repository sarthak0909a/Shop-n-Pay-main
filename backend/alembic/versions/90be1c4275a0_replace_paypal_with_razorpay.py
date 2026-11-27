"""Replace the unused PayPal order reference with Razorpay references.

Revision ID: 90be1c4275a0
Revises: f38b09c51a24
"""
from alembic import op
import sqlalchemy as sa

revision = "90be1c4275a0"
down_revision = "f38b09c51a24"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_constraint("orders_paypal_order_id_key", "orders", type_="unique")
    op.alter_column("orders", "paypal_order_id", new_column_name="razorpay_order_id")
    op.create_unique_constraint("uq_orders_razorpay_order_id", "orders", ["razorpay_order_id"])
    op.add_column("orders", sa.Column("razorpay_payment_id", sa.String(100), nullable=True))
    op.create_unique_constraint("uq_orders_razorpay_payment_id", "orders", ["razorpay_payment_id"])


def downgrade():
    op.drop_constraint("uq_orders_razorpay_payment_id", "orders", type_="unique")
    op.drop_column("orders", "razorpay_payment_id")
    op.drop_constraint("uq_orders_razorpay_order_id", "orders", type_="unique")
    op.alter_column("orders", "razorpay_order_id", new_column_name="paypal_order_id")
    op.create_unique_constraint("orders_paypal_order_id_key", "orders", ["paypal_order_id"])
