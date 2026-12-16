"""Panel del día: agua, movimiento, lectura y una línea por día; rachas de lo que dejas; rueda de la vida.

Revision ID: 0009
Revises: 0008 si está la lista de deseos (PR aparte), si no 0007
"""

from pathlib import Path

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = '0009'
# La lista de deseos (0008) va en otro PR: esta migración se encadena detrás si ya está, para que nunca haya
# dos cabezas da igual qué PR se fusione antes.
down_revision = '0008' if any(Path(__file__).parent.glob('0008_*.py')) else '0007'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('day_logs',
    sa.Column('day', sa.Date(), nullable=False),
    sa.Column('water', sa.SmallInteger(), server_default='0', nullable=False),
    sa.Column('move_minutes', sa.Integer(), server_default='0', nullable=False),
    sa.Column('pages', sa.Integer(), server_default='0', nullable=False),
    sa.Column('line', sa.Text(), nullable=True),
    sa.Column('top_done', postgresql.JSONB(astext_type=sa.Text()), server_default='[]', nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.PrimaryKeyConstraint('day')
    )
    op.create_table('quit_streaks',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('name', sa.Text(), nullable=False),
    sa.Column('since', sa.Date(), nullable=False),
    sa.Column('best_days', sa.Integer(), server_default='0', nullable=False),
    sa.Column('resets', sa.Integer(), server_default='0', nullable=False),
    sa.Column('color', sa.String(length=20), nullable=False),
    sa.Column('archived_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('wheel_ratings',
    sa.Column('day', sa.Date(), nullable=False),
    sa.Column('scores', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.PrimaryKeyConstraint('day')
    )


def downgrade() -> None:
    op.drop_table('wheel_ratings')
    op.drop_table('quit_streaks')
    op.drop_table('day_logs')
