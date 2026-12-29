"""Add an optional daily calorie target and meal-log nutrition provenance."""

import sqlalchemy as sa

from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("profiles", sa.Column("daily_calorie_target", sa.Integer(), nullable=True))
    op.add_column("meal_logs", sa.Column("nutrition_complete", sa.Boolean(), nullable=True))


def downgrade():
    op.drop_column("meal_logs", "nutrition_complete")
    op.drop_column("profiles", "daily_calorie_target")
