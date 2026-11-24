"""Store source observations and private recipes for Discover."""

import sqlalchemy as sa

from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "recipe_sources",
        sa.Column("key", sa.String(75), primary_key=True),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
    )
    op.create_index("ix_recipe_sources_title", "recipe_sources", ["title"])
    op.create_index("ix_recipe_sources_fetched_at", "recipe_sources", ["fetched_at"])
    op.create_table(
        "personal_recipes",
        sa.Column("key", sa.String(75), primary_key=True),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
    )
    op.create_index("ix_personal_recipes_user_id", "personal_recipes", ["user_id"])


def downgrade():
    op.drop_table("personal_recipes")
    op.drop_table("recipe_sources")
