"""Aprendizaje (temas, aprendido, dudas, conceptos, plan 30/60/90) y caché de respuestas de Claude.

Revision ID: 0006
Revises: 0005
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = '0006'
down_revision = '0005'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('learning_topics',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('name', sa.Text(), nullable=False),
    sa.Column('area', sa.String(length=40), nullable=True),
    sa.Column('color', sa.String(length=20), nullable=False),
    sa.Column('level', sa.SmallInteger(), nullable=False),
    sa.Column('target_level', sa.SmallInteger(), nullable=False),
    sa.Column('priority', sa.SmallInteger(), nullable=False),
    sa.Column('notes', sa.Text(), nullable=False),
    sa.Column('resources', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('sort', sa.Float(), nullable=False),
    sa.Column('archived_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint('level BETWEEN 0 AND 5 AND target_level BETWEEN 0 AND 5', name='ck_learning_topics_level'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('learning_entries',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('topic_id', sa.UUID(), nullable=True),
    sa.Column('kind', sa.String(length=10), nullable=False),
    sa.Column('day', sa.Date(), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('answer', sa.Text(), nullable=True),
    sa.Column('answered_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('due_on', sa.Date(), nullable=True),
    sa.Column('interval_days', sa.Integer(), nullable=False),
    sa.Column('ease', sa.Float(), nullable=False),
    sa.Column('reviews', sa.Integer(), nullable=False),
    sa.Column('lapses', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['topic_id'], ['learning_topics.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_learning_entries_topic_id'), 'learning_entries', ['topic_id'], unique=False)
    op.create_index(op.f('ix_learning_entries_kind'), 'learning_entries', ['kind'], unique=False)
    op.create_index(op.f('ix_learning_entries_day'), 'learning_entries', ['day'], unique=False)
    op.create_index(op.f('ix_learning_entries_due_on'), 'learning_entries', ['due_on'], unique=False)
    op.create_table('learning_goals',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('title', sa.Text(), nullable=False),
    sa.Column('phase', sa.SmallInteger(), nullable=False),
    sa.Column('topic_id', sa.UUID(), nullable=True),
    sa.Column('done_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('sort', sa.Float(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['topic_id'], ['learning_topics.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('ai_cache',
    sa.Column('key', sa.String(length=100), nullable=False),
    sa.Column('value', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.PrimaryKeyConstraint('key')
    )
    op.create_index(op.f('ix_ai_cache_created_at'), 'ai_cache', ['created_at'], unique=False)
    op.add_column('time_entries', sa.Column('topic_id', sa.UUID(), nullable=True))
    op.create_foreign_key('fk_time_entries_topic', 'time_entries', 'learning_topics', ['topic_id'], ['id'],
                          ondelete='SET NULL')
    op.create_index(op.f('ix_time_entries_topic_id'), 'time_entries', ['topic_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_time_entries_topic_id'), table_name='time_entries')
    op.drop_constraint('fk_time_entries_topic', 'time_entries', type_='foreignkey')
    op.drop_column('time_entries', 'topic_id')
    op.drop_table('ai_cache')
    op.drop_table('learning_goals')
    op.drop_table('learning_entries')
    op.drop_table('learning_topics')
