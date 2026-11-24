"""Add product identities, dated observations and pantry inventory history."""

import sqlalchemy as sa

from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def ref(name, target, *, nullable=False, ondelete=None, primary_key=False):
    return sa.Column(
        name,
        {
            "ingredients.id": sa.String(36),
            "grocery_products.id": sa.String(32),
            "grocery_variants.barcode": sa.String(14),
        }.get(target, sa.Integer()),
        sa.ForeignKey(target, ondelete=ondelete),
        nullable=nullable,
        primary_key=primary_key,
    )


def value(name, kind, *, nullable=False, primary_key=False):
    return sa.Column(name, kind, nullable=nullable, primary_key=primary_key)


def upgrade():
    op.create_table(
        "personal_taste",
        ref("user_id", "users.id", ondelete="CASCADE", primary_key=True),
        value("details", sa.JSON()),
    )
    op.add_column(
        "planned_meals", sa.Column("locked", sa.Boolean(), nullable=False, server_default=sa.false())
    )
    op.create_table(
        "ingredient_variants",
        ref("id", "ingredients.id", primary_key=True),
        ref("base_id", "ingredients.id"),
        value("label", sa.String(90)),
    )
    op.create_table(
        "grocery_products",
        value("id", sa.String(32), primary_key=True),
        value("name", sa.String(150)),
        value("brand", sa.String(100)),
        value("category", sa.String(60)),
        ref("ingredient_id", "ingredients.id", nullable=True),
    )
    op.create_table(
        "grocery_variants",
        value("barcode", sa.String(14), primary_key=True),
        ref("product_id", "grocery_products.id"),
        value("pack", sa.String(70)),
        value("quantity", sa.Integer(), nullable=True),
        value("unit", sa.String(8), nullable=True),
        value("details", sa.JSON()),
        value("observed_at", sa.DateTime(timezone=True)),
    )
    op.create_table(
        "retail_observations",
        value("provider", sa.String(30), primary_key=True),
        value("listing", sa.String(80), primary_key=True),
        value("pincode", sa.String(6), primary_key=True),
        value("observed_at", sa.DateTime(timezone=True), primary_key=True),
        ref("barcode", "grocery_variants.barcode", nullable=True),
        value("attributes", sa.JSON()),
    )
    op.create_table(
        "pantry_imports",
        value("id", sa.Integer(), primary_key=True),
        ref("user_id", "users.id", ondelete="CASCADE"),
        value("request_key", sa.String(36)),
        ref("expense_id", "expenses.id", nullable=True, ondelete="SET NULL"),
        value("method", sa.String(16)),
        value("retailer", sa.String(80)),
        value("purchased_on", sa.Date(), nullable=True),
        value("food_total", sa.Integer()),
        value("stock_count", sa.Integer()),
        value("created_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("user_id", "request_key"),
    )
    op.create_table(
        "pantry_import_keys",
        ref("user_id", "users.id", ondelete="CASCADE", primary_key=True),
        value("fingerprint", sa.String(64), primary_key=True),
        ref("import_id", "pantry_imports.id", ondelete="CASCADE"),
    )
    op.create_table(
        "pantry_batches",
        value("id", sa.Integer(), primary_key=True),
        ref("user_id", "users.id", ondelete="CASCADE"),
        ref("ingredient_id", "ingredients.id", nullable=True),
        ref("barcode", "grocery_variants.barcode", nullable=True),
        ref("import_id", "pantry_imports.id", nullable=True, ondelete="SET NULL"),
        value("name", sa.String(150)),
        value("quantity", sa.Integer()),
        value("unit", sa.String(8)),
        value("expires_on", sa.Date(), nullable=True),
        value("purchased_on", sa.Date(), nullable=True),
        value("created_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("quantity >= 0"),
        sa.CheckConstraint("unit in ('g','ml','each')"),
    )
    op.create_table(
        "pantry_movements",
        value("id", sa.Integer(), primary_key=True),
        ref("user_id", "users.id", ondelete="CASCADE"),
        ref("ingredient_id", "ingredients.id", nullable=True),
        ref("batch_id", "pantry_batches.id", nullable=True, ondelete="SET NULL"),
        ref("meal_log_id", "meal_logs.id", nullable=True, ondelete="CASCADE"),
        value("name", sa.String(150)),
        value("delta", sa.Integer()),
        value("unit", sa.String(8)),
        value("expires_on", sa.Date(), nullable=True),
        value("action", sa.String(10)),
        value("reversed", sa.Boolean()),
        value("created_at", sa.DateTime(timezone=True)),
    )
    for table, fields in {
        "ingredient_variants": ["base_id"],
        "grocery_products": ["name", "ingredient_id"],
        "grocery_variants": ["product_id"],
        "retail_observations": ["observed_at"],
        "pantry_imports": ["user_id"],
        "pantry_import_keys": ["import_id"],
        "pantry_batches": ["user_id", "ingredient_id"],
        "pantry_movements": ["user_id", "meal_log_id"],
    }.items():
        for field in fields:
            op.create_index(f"ix_{table}_{field}", table, [field])


def downgrade():
    op.drop_table("personal_taste")
    op.drop_column("planned_meals", "locked")
    for table in (
        "pantry_movements",
        "pantry_batches",
        "pantry_import_keys",
        "pantry_imports",
        "retail_observations",
        "grocery_variants",
        "grocery_products",
        "ingredient_variants",
    ):
        op.drop_table(table)
