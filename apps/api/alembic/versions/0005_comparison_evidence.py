"""Keep prepared checkout evidence and index delivery observations."""

import sqlalchemy as sa

from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("shop_quotes", sa.Column("evidence", sa.JSON(), nullable=True))
    op.create_index(
        "ix_retail_pincode_observed", "retail_observations", ["provider", "pincode", "observed_at"]
    )


def downgrade():
    op.drop_index("ix_retail_pincode_observed", table_name="retail_observations")
    op.drop_column("shop_quotes", "evidence")
