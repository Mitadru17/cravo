"""Keep the provenance of the selected shopping area."""

import sqlalchemy as sa

from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("food_settings", sa.Column("location", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("food_settings", "location")
