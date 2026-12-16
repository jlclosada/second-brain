"""Lista de deseos, versión completa: marca, subcategoría, etiquetas, foto local, historial y aviso de precio.

La 0008 creó una tabla sencilla; esta la sustituye por la completa y conserva lo que hubiera apuntado.

Revision ID: 0009
Revises: 0008
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = '0009'
down_revision = '0008'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_index(op.f('ix_wishlist_items_category'), table_name='wishlist_items')
    op.drop_index(op.f('ix_wishlist_items_purchased_at'), table_name='wishlist_items')
    op.rename_table('wishlist_items', 'wishlist_items_old')
    op.create_table('wishlist_items',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('url', sa.Text(), nullable=True),
    sa.Column('store', sa.String(length=120), nullable=True),
    sa.Column('title', sa.Text(), nullable=False),
    sa.Column('brand', sa.String(length=120), nullable=True),
    sa.Column('description', sa.Text(), nullable=True),
    sa.Column('category', sa.String(length=40), nullable=False),
    sa.Column('subcategory', sa.String(length=60), nullable=True),
    sa.Column('tags', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('price', sa.Numeric(precision=12, scale=2), nullable=True),
    sa.Column('currency', sa.String(length=3), nullable=False),
    sa.Column('target_price', sa.Numeric(precision=12, scale=2), nullable=True),
    sa.Column('price_history', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('priority', sa.SmallInteger(), nullable=False),
    sa.Column('notes', sa.Text(), nullable=False),
    sa.Column('image_path', sa.Text(), nullable=True),
    sa.Column('status', sa.String(length=10), nullable=False),
    sa.Column('enrich_status', sa.String(length=10), nullable=False),
    sa.Column('enrich_error', sa.Text(), nullable=True),
    sa.Column('category_source', sa.String(length=10), nullable=False),
    sa.Column('source', sa.String(length=10), nullable=False),
    sa.Column('bought_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('bought_price', sa.Numeric(precision=12, scale=2), nullable=True),
    sa.Column('checked_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint('priority BETWEEN 1 AND 3', name='ck_wishlist_priority'),
    sa.CheckConstraint("status IN ('wanted', 'bought', 'dropped')", name='ck_wishlist_status'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_wishlist_items_store'), 'wishlist_items', ['store'], unique=False)
    op.create_index(op.f('ix_wishlist_items_category'), 'wishlist_items', ['category'], unique=False)
    op.create_index(op.f('ix_wishlist_items_status'), 'wishlist_items', ['status'], unique=False)
    op.create_index(op.f('ix_wishlist_items_created_at'), 'wishlist_items', ['created_at'], unique=False)

    op.execute("""
        INSERT INTO wishlist_items (id, url, store, title, category, tags, price, currency, price_history, priority,
                                    notes, status, enrich_status, category_source, source, bought_at, created_at,
                                    updated_at)
        SELECT id, url, store, title, CASE WHEN category = 'Cocina' THEN 'Hogar' ELSE category END, '[]'::jsonb,
               price, currency, '[]'::jsonb, priority, notes,
               CASE WHEN purchased_at IS NULL THEN 'wanted' ELSE 'bought' END, 'ready', category_source, 'app',
               purchased_at, created_at, created_at
        FROM wishlist_items_old
    """)
    op.drop_table('wishlist_items_old')


def downgrade() -> None:
    op.drop_table('wishlist_items')
    op.create_table('wishlist_items',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('title', sa.Text(), nullable=False),
    sa.Column('url', sa.Text(), nullable=True),
    sa.Column('store', sa.String(length=120), nullable=True),
    sa.Column('price', sa.Numeric(precision=12, scale=2), nullable=True),
    sa.Column('currency', sa.String(length=3), nullable=False),
    sa.Column('category', sa.String(length=40), nullable=False),
    sa.Column('category_source', sa.String(length=10), nullable=False),
    sa.Column('priority', sa.SmallInteger(), nullable=False),
    sa.Column('notes', sa.Text(), nullable=False),
    sa.Column('purchased_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint('priority BETWEEN 1 AND 3', name='ck_wishlist_items_priority'),
    sa.CheckConstraint('price IS NULL OR price >= 0', name='ck_wishlist_items_price'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_wishlist_items_category'), 'wishlist_items', ['category'], unique=False)
    op.create_index(op.f('ix_wishlist_items_purchased_at'), 'wishlist_items', ['purchased_at'], unique=False)
